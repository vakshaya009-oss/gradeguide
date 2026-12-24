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
    corrected_ocr_text: Optional[str] = None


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


# ---------------------------------------------------------------------------
# Student/Admin: OCR-Only Extraction (NO grading or mark allocation)
# ---------------------------------------------------------------------------
@app.post("/api/submissions/{submission_id}/ocr")
def extract_submission_ocr(submission_id: str, user: dict = Depends(require_auth)) -> dict:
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
        raise HTTPException(status_code=403, detail="Not authorized to run OCR on this submission.")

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

    sb.table("submissions").update({"status": "ocr_processing", "error_message": None}).eq(
        "id", submission_id
    ).execute()

    try:
        from engine.segmenter import segment_answers

        combined_texts: list[str] = []
        all_words: list[OCRWord] = []
        page_confidences: list[float] = []
        page_summaries: list[dict] = []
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
            low_conf = page_avg_conf < settings.ocr_confidence_threshold or not page_text

            combined_texts.append(page_text)
            all_words.extend(page_words)
            page_confidences.append(page_avg_conf)
            page_summaries.append(
                {
                    "page_order": page_row["page_order"],
                    "ocr_text": page_text,
                    "ocr_confidence": page_avg_conf,
                    "low_confidence_flag": low_conf,
                }
            )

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
        segments = segment_answers(
            ocr_text=full_ocr_text,
            ocr_words=all_words,
            low_confidence_threshold=settings.ocr_confidence_threshold,
            default_confidence=overall_ocr_conf,
        )
        has_flagged = (
            overall_ocr_conf < settings.ocr_confidence_threshold
            or not full_ocr_text
            or any(p["low_confidence_flag"] for p in page_summaries)
            or any(bool(s.low_confidence_words) for s in segments)
        )

        # NO marks decided during OCR
        next_status = "needs_review" if has_flagged else "uploaded"
        sb.table("submissions").update(
            {
                "status": next_status,
                "combined_ocr_text": full_ocr_text,
                "average_ocr_confidence": overall_ocr_conf,
                "has_flagged_answers": has_flagged,
                "error_message": None,
            }
        ).eq("id", submission_id).execute()

        return {
            "submission_id": submission_id,
            "status": next_status,
            "average_ocr_confidence": overall_ocr_conf,
            "has_flagged_text": has_flagged,
            "pages": page_summaries,
            "segmented_answers": [s.model_dump() for s in segments],
            "marks_decided": False,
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
        raise HTTPException(status_code=500, detail=f"OCR extraction failed: {exc}") from exc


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

    update_payload: dict = {
        "manual_override_marks": payload.manual_override_marks,
        "manual_override_notes": payload.manual_override_notes.strip(),
        "marks_awarded": payload.manual_override_marks,
        "status": new_status,
        "highlight_color": new_color,
        "flagged_for_review": False,
        "reviewed_by": admin["id"],
        "reviewed_at": now_iso,
    }
    if payload.corrected_ocr_text is not None:
        update_payload["extracted_answer"] = payload.corrected_ocr_text.strip()

    # Append immutable audit entry to rule_trace
    existing_trace = list(row.get("rule_trace") or [])
    prev_marks = float(row.get("marks_awarded") or 0.0)
    existing_trace.append(
        {
            "step": "admin_manual_review",
            "rule": "manual_override",
            "delta": round(payload.manual_override_marks - prev_marks, 2),
            "running_total": payload.manual_override_marks,
            "detail": (
                f"Reviewed by {admin.get('email') or admin['id']} at {now_iso}. "
                f"Marks changed {prev_marks} -> {payload.manual_override_marks}."
                + (" OCR text updated." if payload.corrected_ocr_text is not None else "")
                + (f" Notes: {payload.manual_override_notes.strip()}" if payload.manual_override_notes.strip() else "")
            ),
        }
    )
    update_payload["rule_trace"] = existing_trace

    sb.table("evaluation_results").update(update_payload).eq("id", result_id).execute()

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


# ---------------------------------------------------------------------------
# Annotated Colour-Coded Answer Script Download (Original File Unchanged)
# ---------------------------------------------------------------------------
@app.get("/api/submissions/{submission_id}/annotated-script")
def download_annotated_script(submission_id: str, user: dict = Depends(require_auth)):
    from fastapi.responses import HTMLResponse
    from services.study_pdf import build_annotated_script_html

    sb = get_supabase_admin()
    sub_resp = (
        sb.table("submissions")
        .select("*, subjects(name), examinations(title)")
        .eq("id", submission_id)
        .maybe_single()
        .execute()
    )
    submission = sub_resp.data
    if not submission:
        raise HTTPException(status_code=404, detail="Submission not found.")
    if user.get("role") != "admin" and submission["student_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to access this submission.")

    res_resp = (
        sb.table("evaluation_results")
        .select("*")
        .eq("submission_id", submission_id)
        .order("question_number")
        .execute()
    )
    html_doc = build_annotated_script_html(submission, res_resp.data or [])
    return HTMLResponse(
        content=html_doc,
        headers={
            "Content-Disposition": f'attachment; filename="gradeguide-annotated-{submission_id[:8]}.html"'
        },
    )


# ---------------------------------------------------------------------------
# AI Study Assistant (Textbook-First with Optional LLM Fallback)
# ---------------------------------------------------------------------------
class StudyAssistantRequest(BaseModel):
    message: str = Field(min_length=2, max_length=2000)
    subject_id: Optional[str] = None
    semester: Optional[str] = None
    max_marks: Optional[float] = None
    mode: str = "explain"


@app.post("/api/study-assistant")
def study_assistant(payload: StudyAssistantRequest, user: dict = Depends(require_auth)) -> dict:
    from services.llm_fallback import generate_answer_with_fallback

    sb = get_supabase_admin()
    subject_name: Optional[str] = None
    context_excerpt: Optional[str] = None

    if payload.subject_id:
        subj = sb.table("subjects").select("name").eq("id", payload.subject_id).maybe_single().execute()
        if subj.data:
            subject_name = subj.data["name"]

        # Search approved reference answers first, then textbook pages
        ref_q = (
            sb.table("exam_questions")
            .select("question_number, question_text, reference_answer")
            .eq("subject_id", payload.subject_id)
            .limit(3)
            .execute()
        )
        excerpts: list[str] = []
        for q in (ref_q.data or []):
            excerpts.append(f"[{q['question_number']}] {q['question_text']}\n{q['reference_answer'][:700]}")

        tbs = sb.table("textbooks").select("id").eq("subject_id", payload.subject_id).limit(2).execute()
        tb_ids = [t["id"] for t in (tbs.data or [])]
        if tb_ids:
            pages = (
                sb.table("textbook_pages")
                .select("page_number, content")
                .in_("textbook_id", tb_ids)
                .limit(2)
                .execute()
            )
            for p in (pages.data or []):
                excerpts.append(f"[Textbook p.{p['page_number']}] {p['content'][:800]}")

        if excerpts:
            context_excerpt = "\n\n".join(excerpts)

    try:
        result = generate_answer_with_fallback(
            question=payload.message,
            textbook_excerpt=context_excerpt,
            subject_name=subject_name,
            semester=payload.semester,
            max_marks=payload.max_marks,
            mode=payload.mode if payload.mode in ("explain", "answer", "revision", "questions") else "explain",
            user_id=user["id"],
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LLM fallback failed: {exc}") from exc

    return {**result, "grading_capability": False}


# ---------------------------------------------------------------------------
# Weak Subject Study Guide PDF Generator
# ---------------------------------------------------------------------------
class StudyGuidePdfRequest(BaseModel):
    subject_name: str = Field(min_length=1, max_length=200)
    semester: str = "All Semesters"
    unit: str = "All Units"
    weak_topics: list[str] = Field(default_factory=list)


@app.post("/api/study-guide/pdf")
def generate_study_guide_pdf(payload: StudyGuidePdfRequest, user: dict = Depends(require_auth)):
    from fastapi.responses import Response
    from services.study_pdf import build_simple_pdf

    topics = payload.weak_topics or ["Core Definitions", "Key Concepts & Derivations", "Exam Practice"]
    sections: list[tuple[str, list[str]]] = [
        (
            "Overview",
            [
                f"Subject: {payload.subject_name}",
                f"Semester: {payload.semester}",
                f"Unit / Module: {payload.unit}",
                f"Student: {user.get('full_name') or user.get('email')}",
            ],
        ),
        (
            "Personalized Study Plan",
            [f"{idx}. Focus on '{t}' — review textbook definitions, write one worked example, and self-test." for idx, t in enumerate(topics, 1)],
        ),
        (
            "Topic Explanations & Important Concepts",
            [f"- {t}: Break down the core principle, key terms, and formulas from your uploaded syllabus notes." for t in topics],
        ),
        (
            "Practice Questions & Quick Revision Points",
            [
                "1. Define the core terms covered in this unit in 2-3 sentences.",
                "2. Compare the two main methods/models in this unit with one example each.",
                "3. Revise key equations, diagrams, and edge cases before the exam.",
            ],
        ),
    ]
    pdf_bytes = build_simple_pdf(f"GradeGuide Study Plan — {payload.subject_name}", sections)
    safe_name = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in payload.subject_name)[:40]
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="gradeguide-study-{safe_name}.pdf"'},
    )


# ---------------------------------------------------------------------------
# Admin: LLM Usage & Error Monitoring
# ---------------------------------------------------------------------------
@app.get("/api/admin/llm-usage")
def admin_llm_usage(admin: dict = Depends(require_admin)) -> dict:
    from services.llm_fallback import get_llm_usage_summary

    return get_llm_usage_summary()


# ---------------------------------------------------------------------------
# Chapter-Wise Smart MCQ Quiz Module (Separate from deterministic exam grading)
# ---------------------------------------------------------------------------
class QuizGenerateRequest(BaseModel):
    subject_id: str
    chapter_id: str
    semester: Optional[str] = None
    question_count: int = Field(default=10, ge=5, le=20)
    difficulty: str = "medium"
    timer_minutes: Optional[int] = Field(default=None, ge=1, le=120)


class QuizSubmitRequest(BaseModel):
    responses: dict[str, Optional[int]] = Field(default_factory=dict)
    time_taken_seconds: int = Field(default=0, ge=0)


@app.post("/api/quiz/generate")
def generate_quiz(payload: QuizGenerateRequest, user: dict = Depends(require_auth)) -> dict:
    from services.quiz_service import generate_chapter_mcqs

    if payload.question_count not in (5, 10, 15, 20):
        raise HTTPException(status_code=400, detail="question_count must be 5, 10, 15, or 20.")
    difficulty = payload.difficulty.lower()
    if difficulty not in ("easy", "medium", "hard"):
        raise HTTPException(status_code=400, detail="difficulty must be easy, medium, or hard.")

    sb = get_supabase_admin()

    subj = sb.table("subjects").select("id, name").eq("id", payload.subject_id).maybe_single().execute()
    if not subj.data:
        raise HTTPException(status_code=404, detail="Subject not found.")
    subject_name = subj.data["name"]

    chap = sb.table("chapters").select("id, title").eq("id", payload.chapter_id).maybe_single().execute()
    if not chap.data:
        raise HTTPException(status_code=404, detail="Chapter not found.")
    chapter_name = chap.data["title"]

    # Retrieve actual textbook content for this subject/chapter
    excerpts: list[str] = []
    tbs = sb.table("textbooks").select("id, title").eq("subject_id", payload.subject_id).limit(5).execute()
    tb_ids = [t["id"] for t in (tbs.data or [])]
    if tb_ids:
        pages = (
            sb.table("textbook_pages")
            .select("page_number, content")
            .in_("textbook_id", tb_ids)
            .limit(12)
            .execute()
        )
        # Prioritize pages that mention words from the chapter title
        chapter_words = {w.lower() for w in chapter_name.split() if len(w) > 3}
        scored_pages = []
        for p in (pages.data or []):
            content = p.get("content") or ""
            lower_c = content.lower()
            hits = sum(1 for w in chapter_words if w in lower_c)
            scored_pages.append((hits, p.get("page_number", 0), content))
        scored_pages.sort(key=lambda x: (-x[0], x[1]))
        for _, pg, content in scored_pages[:6]:
            if content.strip():
                excerpts.append(f"[Page {pg}] {content[:2000]}")

    topics = sb.table("topics").select("title, summary").eq("chapter_id", payload.chapter_id).limit(10).execute()
    for t in (topics.data or []):
        line = f"[Topic: {t['title']}] {t.get('summary') or ''}".strip()
        if line:
            excerpts.append(line)

    textbook_content = "\n\n".join(excerpts) if excerpts else None

    try:
        questions, source_type = generate_chapter_mcqs(
            chapter_name=chapter_name,
            subject_name=subject_name,
            question_count=payload.question_count,
            difficulty=difficulty,  # type: ignore[arg-type]
            textbook_content=textbook_content,
            user_id=user["id"],
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    insert_res = (
        sb.table("quiz_sessions")
        .insert(
            {
                "student_id": user["id"],
                "subject_id": payload.subject_id,
                "chapter_id": payload.chapter_id,
                "semester": payload.semester,
                "subject_name": subject_name,
                "chapter_name": chapter_name,
                "difficulty": difficulty,
                "question_count": payload.question_count,
                "timer_minutes": payload.timer_minutes,
                "source_type": source_type,
                "questions": questions,
                "total_questions": len(questions),
                "status": "in_progress",
            }
        )
        .execute()
    )
    quiz_row = (insert_res.data or [{}])[0]

    # Never expose correct_option_index or explanation before submission
    safe_questions = [
        {"id": q["id"], "question": q["question"], "options": q["options"]}
        for q in questions
    ]

    return {
        "quiz_id": quiz_row.get("id"),
        "subject_name": subject_name,
        "chapter_name": chapter_name,
        "difficulty": difficulty,
        "timer_minutes": payload.timer_minutes,
        "source_type": source_type,
        "total_questions": len(safe_questions),
        "questions": safe_questions,
    }


@app.post("/api/quiz/{quiz_id}/submit")
def submit_quiz(
    quiz_id: str,
    payload: QuizSubmitRequest,
    user: dict = Depends(require_auth),
) -> dict:
    from datetime import datetime, timezone
    from services.quiz_service import score_quiz_submission

    sb = get_supabase_admin()
    session_res = (
        sb.table("quiz_sessions")
        .select("*")
        .eq("id", quiz_id)
        .maybe_single()
        .execute()
    )
    session = session_res.data
    if not session:
        raise HTTPException(status_code=404, detail="Quiz session not found.")
    if session["student_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied.")

    questions = session.get("questions") or []
    scored = score_quiz_submission(questions, payload.responses)
    completed_at = datetime.now(timezone.utc).isoformat()

    sb.table("quiz_sessions").update(
        {
            "student_responses": payload.responses,
            "correct_answers": scored["correct_answers"],
            "score": scored["score"],
            "total_questions": scored["total_questions"],
            "correct_count": scored["correct_count"],
            "incorrect_count": scored["incorrect_count"],
            "unanswered_count": scored["unanswered_count"],
            "percentage": scored["percentage"],
            "time_taken_seconds": payload.time_taken_seconds,
            "performance_status": scored["performance_status"],
            "status": "completed",
            "completed_at": completed_at,
        }
    ).eq("id", quiz_id).execute()

    return {
        "quiz_id": quiz_id,
        "subject_name": session.get("subject_name"),
        "chapter_name": session.get("chapter_name"),
        "difficulty": session.get("difficulty"),
        "time_taken_seconds": payload.time_taken_seconds,
        "completed_at": completed_at,
        **scored,
    }


@app.get("/api/quiz/history")
def quiz_history(user: dict = Depends(require_auth)) -> list[dict]:
    sb = get_supabase_admin()
    res = (
        sb.table("quiz_sessions")
        .select(
            "id, subject_id, chapter_id, subject_name, chapter_name, semester, difficulty, "
            "question_count, source_type, score, total_questions, correct_count, "
            "incorrect_count, unanswered_count, percentage, time_taken_seconds, "
            "performance_status, status, completed_at, created_at"
        )
        .eq("student_id", user["id"])
        .eq("status", "completed")
        .order("completed_at", desc=True)
        .execute()
    )
    return res.data or []


@app.post("/api/submissions/{submission_id}/smart-check")
def smart_check_submission(
    submission_id: str,
    user: dict = Depends(require_auth),
) -> dict:
    """Optional AI-assisted check that evaluates ONLY the answers the student actually wrote.

    - Strictly separate from deterministic exam grading (`backend/engine/`).
    - Checks conceptual correctness via Gemini and provides textbook-based correct answers.
    """
    import json
    import re
    from google import genai  # type: ignore
    from google.genai import types  # type: ignore
    from services.llm_fallback import log_llm_event

    settings = get_settings()
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=503,
            detail="GEMINI_API_KEY is not configured. Add it in environment variables to use Smart Check.",
        )

    sb = get_supabase_admin()
    sub_res = (
        sb.table("submissions")
        .select("id, student_id, subject_id, examination_id, combined_ocr_text")
        .eq("id", submission_id)
        .maybe_single()
        .execute()
    )
    sub = sub_res.data
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found.")
    if sub["student_id"] != user["id"] and user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Access denied.")

    ocr_text = (sub.get("combined_ocr_text") or "").strip()
    if not ocr_text:
        raise HTTPException(
            status_code=400,
            detail="No extracted text found yet. Click 'Extract Text (OCR Only)' first.",
        )

    # Fetch textbook / reference answers for grounding
    ref_excerpts: list[str] = []
    if sub.get("examination_id"):
        q_res = (
            sb.table("exam_questions")
            .select("question_number, question_text, reference_answer")
            .eq("examination_id", sub["examination_id"])
            .limit(10)
            .execute()
        )
        for q in (q_res.data or []):
            if q.get("reference_answer"):
                ref_excerpts.append(
                    f"[{q['question_number']}] {q['question_text']}\nReference: {q['reference_answer'][:600]}"
                )
    if sub.get("subject_id"):
        tbs = sb.table("textbooks").select("id").eq("subject_id", sub["subject_id"]).limit(3).execute()
        tb_ids = [t["id"] for t in (tbs.data or [])]
        if tb_ids:
            pgs = (
                sb.table("textbook_pages")
                .select("page_number, content")
                .in_("textbook_id", tb_ids)
                .limit(5)
                .execute()
            )
            for p in (pgs.data or []):
                if p.get("content"):
                    ref_excerpts.append(f"[Textbook p.{p['page_number']}] {p['content'][:700]}")

    has_tb = bool(ref_excerpts)
    tb_block = (
        "\n\n".join(ref_excerpts)[:9000]
        if has_tb
        else "No textbook reference material found; use accurate academic knowledge."
    )

    prompt = (
        "You are checking a student's written answer sheet.\n"
        "IMPORTANT: Evaluate ONLY the answers that actually appear in STUDENT ANSWER TEXT below.\n"
        "Do NOT add extra unanswered exam questions.\n"
        "For each written answer, check factual/conceptual correctness and provide the correct answer "
        "based on the TEXTBOOK / REFERENCE MATERIAL when relevant (otherwise accurate academic knowledge).\n\n"
        f"STUDENT ANSWER TEXT:\n{ocr_text[:6000]}\n\n"
        f"TEXTBOOK / REFERENCE MATERIAL:\n{tb_block}\n\n"
        "Return ONLY a valid JSON array where each item has:\n"
        '- "label": string (e.g. "1", "2", "Q1")\n'
        '- "student_answer": string (exact written answer)\n'
        '- "status": "correct" | "partial" | "incorrect"\n'
        '- "highlight_color": "green" | "yellow" | "red"\n'
        '- "correct_answer": string (concise textbook-based correct answer)\n'
        '- "explanation": string (1-2 sentence explanation of why it is correct/partial/incorrect)\n'
        '- "answer_source": "textbook" | "llm" | "hybrid"\n'
    )

    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        resp = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(temperature=0.2),
        )
        raw = (resp.text or "").strip()
        if raw.startswith("```"):
            raw = re.sub(r"^```(?:json)?\s*", "", raw)
            raw = re.sub(r"\s*```$", "", raw)
        try:
            items = json.loads(raw)
        except json.JSONDecodeError:
            m = re.search(r"\[.*\]", raw, flags=re.DOTALL)
            items = json.loads(m.group(0)) if m else []
        if not isinstance(items, list):
            items = []
        log_llm_event("smart_check", "ok", "hybrid" if has_tb else "llm", f"items={len(items)}", user["id"])
    except Exception as exc:
        log_llm_event("smart_check", "error", "hybrid" if has_tb else "llm", str(exc), user["id"])
        raise HTTPException(status_code=502, detail=f"Smart Check failed: {exc}") from exc

    return {
        "submission_id": submission_id,
        "items": items,
        "has_textbook_context": has_tb,
    }
