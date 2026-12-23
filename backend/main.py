"""FastAPI Backend Server for the Independent Textbook-Based Rule-Driven Evaluation Engine.

Endpoints:
- GET  /health
- POST /api/engine/test-evaluate             (Standalone dry-run using sample/provided rubrics — no DB needed)
- POST /api/admin/textbooks/{id}/extract     (Download PDF from Supabase Storage, extract pages, persist to DB)
- POST /api/submissions/{id}/evaluate        (OCR answer-sheet pages -> deterministic rule evaluation -> save to Supabase)
- POST /api/admin/results/{id}/override      (Admin manual review mark override)
- POST /api/chat                             (Optional Gemini academic doubt solver — NEVER used for grading)
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from config import get_settings
from engine import (
    ENGINE_VERSION,
    ConceptRule,
    ExamEvaluationReport,
    MarkingRules,
    OCRWord,
    QuestionRubric,
    evaluate_answer_sheet,
)
from services.doubt_chatbot import DoubtChatbotUnavailableError, ask_academic_doubt
from services.ocr_service import OCRUnavailableError, run_ocr_on_file
from services.pdf_extractor import extract_textbook_pdf
from services.supabase_client import (
    SupabaseNotConfiguredError,
    get_supabase_admin,
    verify_user_jwt,
)

settings = get_settings()

app = FastAPI(
    title="Textbook-Based Rule-Driven Answer Evaluation Engine API",
    version=ENGINE_VERSION,
    description=(
        "Deterministic rule-based examination evaluation backed by Supabase & OCR. "
        "Gemini API is strictly isolated to the optional academic doubt-solving chatbot."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Auth Dependencies
# ---------------------------------------------------------------------------
def require_auth(authorization: Optional[str] = Header(default=None)) -> dict:
    try:
        user = verify_user_jwt(authorization)
    except SupabaseNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not user:
        raise HTTPException(status_code=401, detail="Valid Supabase Bearer token required.")
    return user


def require_admin(user: dict = Depends(require_auth)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin role required.")
    return user


# ---------------------------------------------------------------------------
# Request / Response Models
# ---------------------------------------------------------------------------
class DryRunEvaluateRequest(BaseModel):
    ocr_text: str
    average_ocr_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    rubrics: list[QuestionRubric]


class ManualOverrideRequest(BaseModel):
    manual_override_marks: float = Field(ge=0.0)
    manual_override_notes: str = ""


class DoubtChatRequest(BaseModel):
    message: str = Field(min_length=2, max_length=2000)
    subject_id: Optional[str] = None


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------
@app.get("/health")
def health_check() -> dict:
    return {
        "status": "ok",
        "engine_version": ENGINE_VERSION,
        "grading_uses_llm": False,
        "supabase_configured": settings.supabase_configured,
        "doubt_chatbot_configured": settings.gemini_configured,
    }


# ---------------------------------------------------------------------------
# Standalone Engine Dry-Run (No DB or Fake Data Required)
# ---------------------------------------------------------------------------
@app.post("/api/engine/test-evaluate", response_model=ExamEvaluationReport)
def test_evaluate_engine(payload: DryRunEvaluateRequest) -> ExamEvaluationReport:
    return evaluate_answer_sheet(
        rubrics=payload.rubrics,
        full_ocr_text=payload.ocr_text,
        average_ocr_confidence=payload.average_ocr_confidence,
    )


# ---------------------------------------------------------------------------
# Admin: Extract Uploaded Textbook PDF
# ---------------------------------------------------------------------------
@app.post("/api/admin/textbooks/{textbook_id}/extract")
def extract_textbook(textbook_id: str, admin: dict = Depends(require_admin)) -> dict:
    sb = get_supabase_admin()
    tb_resp = (
        sb.table("textbooks")
        .select("*")
        .eq("id", textbook_id)
        .maybe_single()
        .execute()
    )
    textbook = tb_resp.data
    if not textbook:
        raise HTTPException(status_code=404, detail="Textbook not found.")

    sb.table("textbooks").update(
        {"extraction_status": "processing", "extraction_error": None}
    ).eq("id", textbook_id).execute()

    try:
        pdf_bytes = sb.storage.from_("textbooks").download(textbook["storage_path"])
        pages = extract_textbook_pdf(pdf_bytes)

        # Clear prior extracted pages before re-extracting
        sb.table("textbook_pages").delete().eq("textbook_id", textbook_id).execute()

        rows = [
            {
                "textbook_id": textbook_id,
                "chapter_id": textbook.get("chapter_id"),
                "topic_id": textbook.get("topic_id"),
                "page_number": p.page_number,
                "content": p.content,
                "detected_heading": p.detected_heading,
                "word_count": p.word_count,
            }
            for p in pages
        ]
        if rows:
            # Batch inserts in chunks of 50 pages
            for i in range(0, len(rows), 50):
                sb.table("textbook_pages").insert(rows[i : i + 50]).execute()

        now_iso = datetime.now(timezone.utc).isoformat()
        sb.table("textbooks").update(
            {
                "extraction_status": "completed",
                "total_pages": len(pages),
                "extracted_at": now_iso,
                "extraction_error": None,
            }
        ).eq("id", textbook_id).execute()

        return {
            "textbook_id": textbook_id,
            "extraction_status": "completed",
            "total_pages": len(pages),
            "extracted_by": admin["id"],
        }
    except Exception as exc:
        sb.table("textbooks").update(
            {"extraction_status": "failed", "extraction_error": str(exc)[:1000]}
        ).eq("id", textbook_id).execute()
        raise HTTPException(status_code=500, detail=f"PDF extraction failed: {exc}") from exc


# ---------------------------------------------------------------------------
# Student/Admin: OCR + Deterministic Rule-Based Submission Evaluation
# ---------------------------------------------------------------------------
def _load_rubrics_for_exam(sb, examination_id: str) -> list[QuestionRubric]:
    q_resp = (
        sb.table("exam_questions")
        .select(
            "*, chapters(chapter_number, title), rubric_concepts(*)"
        )
        .eq("examination_id", examination_id)
        .order("question_number")
        .execute()
    )
    questions = q_resp.data or []
    rubrics: list[QuestionRubric] = []

    for q in questions:
        chap = q.get("chapters")
        chapter_ref = (
            f"Chapter {chap['chapter_number']}: {chap['title']}"
            if isinstance(chap, dict) and chap.get("title")
            else None
        )
        p_start = q.get("textbook_page_start")
        p_end = q.get("textbook_page_end")
        if p_start and p_end and p_end != p_start:
            page_ref = f"pp. {p_start}\u2013{p_end}"
        elif p_start:
            page_ref = f"p. {p_start}"
        else:
            page_ref = None

        concepts = [
            ConceptRule(
                id=c["id"],
                concept_label=c["concept_label"],
                description=c.get("description") or "",
                expected_keywords=c.get("expected_keywords") or [],
                accepted_synonyms=c.get("accepted_synonyms") or {},
                incorrect_indicators=c.get("incorrect_indicators") or [],
                marks_allocated=float(c.get("marks_allocated") or 0),
                missing_deduction=float(c.get("missing_deduction") or 0),
                incorrect_deduction=float(c.get("incorrect_deduction") or 0),
                is_mandatory=bool(c.get("is_mandatory")),
                match_mode=c.get("match_mode") or "any",
                min_keyword_matches=int(c.get("min_keyword_matches") or 1),
                order_index=int(c.get("order_index") or 0),
            )
            for c in (q.get("rubric_concepts") or [])
        ]

        raw_rules = q.get("marking_rules") or {}
        rubrics.append(
            QuestionRubric(
                question_id=q["id"],
                question_number=q["question_number"],
                question_text=q["question_text"],
                reference_answer=q["reference_answer"],
                textbook_excerpt=q.get("textbook_excerpt"),
                chapter_reference=chapter_ref,
                textbook_page_reference=page_ref,
                max_marks=float(q["max_marks"]),
                marking_rules=MarkingRules(**raw_rules),
                concepts=concepts,
                is_verified=bool(q.get("is_verified")),
            )
        )
    return rubrics


@app.post("/api/submissions/{submission_id}/evaluate")
def evaluate_submission(submission_id: str, user: dict = Depends(require_auth)) -> dict:
    sb = get_supabase_admin()

    sub_resp = (
        sb.table("submissions")
        .select("*")
        .eq("id", submission_id)
        .maybe_single()
        .execute()
    )
    submission = sub_resp.data
    if not submission:
        raise HTTPException(status_code=404, detail="Submission not found.")

    if user.get("role") != "admin" and submission["student_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to evaluate this submission.")

    pages_resp = (
        sb.table("submission_pages")
        .select("*")
        .eq("submission_id", submission_id)
        .order("page_order")
        .execute()
    )
    pages = pages_resp.data or []
    if not pages:
        raise HTTPException(status_code=400, detail="Submission has no uploaded answer sheet pages.")

    rubrics = _load_rubrics_for_exam(sb, submission["examination_id"])
    if not rubrics:
        raise HTTPException(
            status_code=400,
            detail="Selected examination has no configured reference answers or rubrics yet.",
        )

    sb.table("submissions").update({"status": "ocr_processing", "error_message": None}).eq(
        "id", submission_id
    ).execute()

    try:
        combined_texts: list[str] = []
        all_words: list[OCRWord] = []
        page_confidences: list[float] = []
        running_page = 1

        for page_row in pages:
            file_bytes = sb.storage.from_("answer-sheets").download(page_row["storage_path"])
            ocr_results = run_ocr_on_file(
                file_bytes=file_bytes,
                mime_type=page_row["mime_type"],
                starting_page_number=running_page,
            )
            running_page += len(ocr_results)

            page_text = "\n\n".join(r.text for r in ocr_results if r.text).strip()
            page_words = [w for r in ocr_results for w in r.words]
            page_avg_conf = (
                round(sum(r.average_confidence for r in ocr_results) / len(ocr_results), 4)
                if ocr_results
                else 0.0
            )

            combined_texts.append(page_text)
            all_words.extend(page_words)
            page_confidences.append(page_avg_conf)

            sb.table("submission_pages").update(
                {
                    "ocr_text": page_text,
                    "ocr_confidence": page_avg_conf,
                    "ocr_words_json": [w.model_dump() for w in page_words[:2000]],
                }
            ).eq("id", page_row["id"]).execute()

        full_ocr_text = "\n\n".join(combined_texts).strip()
        overall_ocr_conf = (
            round(sum(page_confidences) / len(page_confidences), 4)
            if page_confidences
            else 0.0
        )

        sb.table("submissions").update({"status": "evaluating"}).eq("id", submission_id).execute()

        # STRICT DETERMINISTIC EVALUATION — ZERO LLM CALLS
        report = evaluate_answer_sheet(
            rubrics=rubrics,
            full_ocr_text=full_ocr_text,
            ocr_words=all_words,
            average_ocr_confidence=overall_ocr_conf,
        )

        # Persist per-question results
        sb.table("evaluation_results").delete().eq("submission_id", submission_id).execute()
        result_rows = [
            {
                "submission_id": submission_id,
                "question_id": qr.question_id,
                "question_number": qr.question_number,
                "extracted_answer": qr.extracted_answer,
                "ocr_confidence": qr.ocr_confidence,
                "marks_awarded": qr.marks_awarded,
                "max_marks": qr.max_marks,
                "deductions_total": qr.deductions_total,
                "status": qr.status,
                "highlight_color": qr.highlight_color,
                "matched_concepts": [c.model_dump() for c in qr.matched_concepts],
                "missing_concepts": [c.model_dump() for c in qr.missing_concepts],
                "incorrect_concepts": [c.model_dump() for c in qr.incorrect_concepts],
                "rule_trace": [t.model_dump() for t in qr.rule_trace],
                "flagged_for_review": qr.flagged_for_review,
                "flag_reasons": qr.flag_reasons,
                "textbook_reference_answer": qr.textbook_reference_answer,
                "chapter_reference": qr.chapter_reference,
                "textbook_page_reference": qr.textbook_page_reference,
            }
            for qr in report.question_results
        ]
        if result_rows:
            sb.table("evaluation_results").insert(result_rows).execute()

        final_status = "needs_review" if report.has_flagged_answers else "evaluated"
        now_iso = datetime.now(timezone.utc).isoformat()
        sb.table("submissions").update(
            {
                "status": final_status,
                "combined_ocr_text": full_ocr_text,
                "average_ocr_confidence": overall_ocr_conf,
                "total_marks_awarded": report.total_marks_awarded,
                "total_max_marks": report.total_max_marks,
                "percentage": report.percentage,
                "has_flagged_answers": report.has_flagged_answers,
                "evaluation_engine_version": ENGINE_VERSION,
                "evaluated_at": now_iso,
                "error_message": None,
            }
        ).eq("id", submission_id).execute()

        return {
            "submission_id": submission_id,
            "status": final_status,
            "report": report.model_dump(),
        }
    except OCRUnavailableError as exc:
        sb.table("submissions").update(
            {"status": "failed", "error_message": str(exc)}
        ).eq("id", submission_id).execute()
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        sb.table("submissions").update(
            {"status": "failed", "error_message": str(exc)[:1000]}
        ).eq("id", submission_id).execute()
        raise HTTPException(status_code=500, detail=f"Evaluation failed: {exc}") from exc


# ---------------------------------------------------------------------------
# Admin: Manual Review Override for Flagged Answers
# ---------------------------------------------------------------------------
@app.post("/api/admin/results/{result_id}/override")
def override_evaluation_result(
    result_id: str,
    payload: ManualOverrideRequest,
    admin: dict = Depends(require_admin),
) -> dict:
    sb = get_supabase_admin()
    row_resp = (
        sb.table("evaluation_results")
        .select("*")
        .eq("id", result_id)
        .maybe_single()
        .execute()
    )
    row = row_resp.data
    if not row:
        raise HTTPException(status_code=404, detail="Evaluation result not found.")

    max_marks = float(row["max_marks"])
    if payload.manual_override_marks > max_marks:
        raise HTTPException(
            status_code=400,
            detail=f"Override marks ({payload.manual_override_marks}) cannot exceed max marks ({max_marks}).",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    ratio = payload.manual_override_marks / max_marks if max_marks > 0 else 0.0
    if ratio >= 0.85:
        new_status, new_color = "correct", "green"
    elif ratio > 0:
        new_status, new_color = "partial", "yellow"
    else:
        new_status, new_color = "incorrect", "red"

    sb.table("evaluation_results").update(
        {
            "manual_override_marks": payload.manual_override_marks,
            "manual_override_notes": payload.manual_override_notes.strip(),
            "marks_awarded": payload.manual_override_marks,
            "status": new_status,
            "highlight_color": new_color,
            "flagged_for_review": False,
            "reviewed_by": admin["id"],
            "reviewed_at": now_iso,
        }
    ).eq("id", result_id).execute()

    # Recompute deterministic submission totals
    all_res_resp = (
        sb.table("evaluation_results")
        .select("marks_awarded, max_marks, flagged_for_review")
        .eq("submission_id", row["submission_id"])
        .execute()
    )
    all_res = all_res_resp.data or []
    total_awarded = round(sum(float(r["marks_awarded"]) for r in all_res), 2)
    total_max = round(sum(float(r["max_marks"]) for r in all_res), 2)
    percentage = round((total_awarded / total_max) * 100.0, 2) if total_max > 0 else 0.0
    still_flagged = any(bool(r["flagged_for_review"]) for r in all_res)

    sb.table("submissions").update(
        {
            "total_marks_awarded": total_awarded,
            "total_max_marks": total_max,
            "percentage": percentage,
            "has_flagged_answers": still_flagged,
            "status": "needs_review" if still_flagged else "reviewed",
            "reviewed_by": admin["id"],
            "reviewed_at": now_iso,
        }
    ).eq("id", row["submission_id"]).execute()

    return {
        "result_id": result_id,
        "submission_id": row["submission_id"],
        "total_marks_awarded": total_awarded,
        "percentage": percentage,
        "has_flagged_answers": still_flagged,
    }


# ---------------------------------------------------------------------------
# Optional Academic Doubt-Solving Chatbot (Gemini API — NEVER Used for Grading)
# ---------------------------------------------------------------------------
@app.post("/api/chat")
def academic_doubt_chat(payload: DoubtChatRequest, user: dict = Depends(require_auth)) -> dict:
    sb = get_supabase_admin()
    subject_name: Optional[str] = None
    context_excerpt: Optional[str] = None

    if payload.subject_id:
        subj = (
            sb.table("subjects")
            .select("name")
            .eq("id", payload.subject_id)
            .maybe_single()
            .execute()
        )
        if subj.data:
            subject_name = subj.data["name"]

        tbs = (
            sb.table("textbooks")
            .select("id")
            .eq("subject_id", payload.subject_id)
            .limit(3)
            .execute()
        )
        tb_ids = [t["id"] for t in (tbs.data or [])]
        if tb_ids:
            pages = (
                sb.table("textbook_pages")
                .select("page_number, content")
                .in_("textbook_id", tb_ids)
                .limit(3)
                .execute()
            )
            if pages.data:
                context_excerpt = "\n\n".join(
                    f"[p. {p['page_number']}] {p['content'][:900]}" for p in pages.data
                )

    try:
        reply = ask_academic_doubt(
            question=payload.message,
            subject_name=subject_name,
            textbook_context=context_excerpt,
        )
    except DoubtChatbotUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    sb.table("doubt_chat_messages").insert(
        [
            {
                "student_id": user["id"],
                "subject_id": payload.subject_id,
                "role": "user",
                "message": payload.message.strip(),
            },
            {
                "student_id": user["id"],
                "subject_id": payload.subject_id,
                "role": "assistant",
                "message": reply,
            },
        ]
    ).execute()

    return {"reply": reply, "grading_capability": False}
