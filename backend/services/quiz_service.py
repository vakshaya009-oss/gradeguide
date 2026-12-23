"""Chapter-Wise Smart MCQ Quiz Generator & Backend Scoring Service.

ARCHITECTURAL ISOLATION:
- Strictly separate from `backend/engine/` deterministic examination grading.
- Gemini is used ONLY to generate practice MCQs from uploaded chapter content.
- Scores are ALWAYS computed deterministically on the backend (never trusted from frontend).
"""

from __future__ import annotations

import json
import re
from typing import Any, Literal, Optional

from config import get_settings
from services.llm_fallback import log_llm_event

Difficulty = Literal["easy", "medium", "hard"]


def _normalize_stem(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def validate_and_dedupe_mcqs(
    raw_items: Any,
    existing_stems: Optional[set[str]] = None,
) -> list[dict[str, Any]]:
    """Validate generated MCQ JSON items and strip invalid or duplicate questions."""
    if not isinstance(raw_items, list):
        return []

    seen = set(existing_stems or set())
    valid: list[dict[str, Any]] = []

    for item in raw_items:
        if not isinstance(item, dict):
            continue

        question = str(item.get("question") or "").strip()
        options_raw = item.get("options")
        explanation = str(item.get("explanation") or "").strip()
        correct_idx = item.get("correct_option_index")

        if not question or len(question) < 8:
            continue
        if not isinstance(options_raw, list) or len(options_raw) != 4:
            continue

        options = [str(o).strip() for o in options_raw]
        if any(not o for o in options):
            continue
        if len({o.lower() for o in options}) < 4:
            continue

        if isinstance(correct_idx, bool) or not isinstance(correct_idx, int):
            continue
        if correct_idx < 0 or correct_idx > 3:
            continue

        stem = _normalize_stem(question)
        if not stem or stem in seen:
            continue

        seen.add(stem)
        valid.append(
            {
                "question": question,
                "options": options,
                "correct_option_index": correct_idx,
                "explanation": explanation or "Based on the chapter textbook concepts.",
            }
        )

    return valid


def _extract_json_array(raw_text: str) -> Any:
    """Safely extract a JSON array from an LLM response (handles markdown code fences)."""
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\[.*\]", cleaned, flags=re.DOTALL)
        if not match:
            return []
        try:
            return json.loads(match.group(0))
        except json.JSONDecodeError:
            return []


def generate_chapter_mcqs(
    chapter_name: str,
    subject_name: str,
    question_count: int,
    difficulty: Difficulty,
    textbook_content: Optional[str] = None,
    user_id: Optional[str] = None,
) -> tuple[list[dict[str, Any]], Literal["textbook", "llm", "hybrid"]]:
    """Generate validated, deduplicated chapter-wise MCQs using Gemini."""
    settings = get_settings()
    if not settings.gemini_api_key:
        log_llm_event("mcq_quiz", "fallback_disabled", "llm", "GEMINI_API_KEY not configured.", user_id)
        raise RuntimeError(
            "GEMINI_API_KEY is not configured in backend/.env. Configure it to generate Smart MCQ Quizzes."
        )

    has_textbook = bool(textbook_content and len(textbook_content.strip()) >= 80)
    source_type: Literal["textbook", "llm", "hybrid"] = "textbook" if has_textbook else "llm"

    from google import genai  # type: ignore
    from google.genai import types  # type: ignore

    client = genai.Client(api_key=settings.gemini_api_key)

    collected: list[dict[str, Any]] = []
    seen_stems: set[str] = set()
    max_attempts = 2

    for attempt in range(max_attempts):
        needed = question_count - len(collected)
        if needed <= 0:
            break

        avoid_block = ""
        if collected:
            avoid_list = "\n".join(f"- {q['question']}" for q in collected)
            avoid_block = f"\nDo NOT repeat or paraphrase any of these questions:\n{avoid_list}\n"

        if has_textbook:
            context_block = (
                "Generate questions STRICTLY from the following uploaded textbook/chapter content. "
                "Do NOT use unrelated general knowledge.\n\n"
                f"TEXTBOOK CONTENT:\n{(textbook_content or '')[:12000]}"
            )
        else:
            context_block = (
                "No uploaded textbook content was found for this chapter. "
                "Generate accurate academic MCQs specifically for this subject and chapter."
            )

        prompt = (
            f"Generate EXACTLY {needed} unique multiple-choice questions.\n"
            f"Subject: {subject_name}\n"
            f"Chapter: {chapter_name}\n"
            f"Difficulty: {difficulty.upper()}\n"
            f"{avoid_block}\n"
            f"{context_block}\n\n"
            "Return ONLY a valid JSON array where each object has:\n"
            '- "question": string\n'
            '- "options": array of exactly 4 distinct strings\n'
            '- "correct_option_index": integer (0, 1, 2, or 3)\n'
            '- "explanation": short 1-2 sentence explanation\n'
        )

        try:
            response = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=(
                        "You are an academic quiz generator. Output strictly valid JSON arrays only. "
                        "Each question must have 4 distinct options and exactly 1 correct answer."
                    ),
                    temperature=0.35 if attempt == 0 else 0.5,
                ),
            )
            parsed = _extract_json_array(response.text or "")
            new_valid = validate_and_dedupe_mcqs(parsed, existing_stems=seen_stems)
            for item in new_valid:
                if len(collected) >= question_count:
                    break
                collected.append(item)
                seen_stems.add(_normalize_stem(item["question"]))
            log_llm_event("mcq_quiz", "ok", source_type, f"attempt={attempt+1} valid={len(new_valid)}", user_id)
        except Exception as exc:
            log_llm_event("mcq_quiz", "error", source_type, str(exc), user_id)
            if attempt == max_attempts - 1 and not collected:
                raise RuntimeError(f"Failed to generate MCQs via Gemini: {exc}") from exc

    if not collected:
        raise RuntimeError("Could not generate valid MCQ questions. Please try again.")

    # Assign stable sequential IDs
    for idx, q in enumerate(collected, 1):
        q["id"] = f"q{idx}"

    return collected, source_type


def performance_label(percentage: float) -> str:
    if percentage >= 85:
        return "Excellent"
    if percentage >= 70:
        return "Good"
    if percentage >= 50:
        return "Needs Improvement"
    return "At Risk"


def score_quiz_submission(
    questions: list[dict[str, Any]],
    responses: dict[str, Any],
) -> dict[str, Any]:
    """Deterministically score a quiz on the backend. Never trusts frontend scores."""
    total = len(questions)
    correct_count = 0
    incorrect_count = 0
    unanswered_count = 0
    correct_answers: dict[str, int] = {}
    breakdown: list[dict[str, Any]] = []

    for q in questions:
        qid = str(q.get("id"))
        correct_idx = int(q["correct_option_index"])
        correct_answers[qid] = correct_idx

        raw_selected = responses.get(qid)
        selected_idx: Optional[int] = None
        if isinstance(raw_selected, int) and not isinstance(raw_selected, bool) and 0 <= raw_selected <= 3:
            selected_idx = raw_selected

        if selected_idx is None:
            status = "unanswered"
            marks = 0
            unanswered_count += 1
        elif selected_idx == correct_idx:
            status = "correct"
            marks = 1
            correct_count += 1
        else:
            status = "incorrect"
            marks = 0
            incorrect_count += 1

        breakdown.append(
            {
                "id": qid,
                "question": q["question"],
                "options": q["options"],
                "selected_option_index": selected_idx,
                "correct_option_index": correct_idx,
                "status": status,
                "marks": marks,
                "explanation": q.get("explanation", ""),
            }
        )

    score = correct_count
    percentage = round((score / total) * 100, 2) if total > 0 else 0.0

    return {
        "total_questions": total,
        "correct_count": correct_count,
        "incorrect_count": incorrect_count,
        "unanswered_count": unanswered_count,
        "score": score,
        "percentage": percentage,
        "performance_status": performance_label(percentage),
        "correct_answers": correct_answers,
        "breakdown": breakdown,
    }
