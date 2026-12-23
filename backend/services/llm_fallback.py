"""Textbook-first answer lookup with optional Gemini LLM fallback.

Tracks usage and errors in memory (and persists to Supabase when configured)
so administrators can monitor LLM activity without exposing API keys.
"""

from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
from typing import Literal, Optional

from config import get_settings

SourceType = Literal["textbook", "llm", "hybrid"]

_LLM_USAGE_LOG: deque[dict] = deque(maxlen=200)


def log_llm_event(
    feature: str,
    status: Literal["ok", "fallback_disabled", "error"],
    source_type: SourceType,
    detail: str = "",
    user_id: Optional[str] = None,
) -> None:
    _LLM_USAGE_LOG.appendleft(
        {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "feature": feature,
            "status": status,
            "source_type": source_type,
            "detail": detail[:240],
            "user_id": user_id,
        }
    )


def get_llm_usage_summary() -> dict:
    events = list(_LLM_USAGE_LOG)
    return {
        "total_calls": len(events),
        "successful_calls": sum(1 for e in events if e["status"] == "ok"),
        "error_calls": sum(1 for e in events if e["status"] == "error"),
        "disabled_calls": sum(1 for e in events if e["status"] == "fallback_disabled"),
        "gemini_configured": get_settings().gemini_configured,
        "gemini_model": get_settings().gemini_model,
        "recent_events": events[:50],
    }


def generate_answer_with_fallback(
    question: str,
    textbook_excerpt: Optional[str] = None,
    subject_name: Optional[str] = None,
    semester: Optional[str] = None,
    max_marks: Optional[float] = None,
    mode: Literal["explain", "answer", "revision", "questions"] = "explain",
    user_id: Optional[str] = None,
) -> dict:
    """Return an answer prioritizing uploaded textbook content, falling back to Gemini if needed."""
    has_textbook = bool(textbook_excerpt and len(textbook_excerpt.strip()) >= 80)
    settings = get_settings()

    if has_textbook and not settings.gemini_api_key:
        log_llm_event("study_assistant", "ok", "textbook", "Answered from uploaded textbook.", user_id)
        return {
            "reply": textbook_excerpt.strip(),
            "source_type": "textbook",
            "source_label": "Uploaded textbook / notes",
            "llm_used": False,
        }

    if not settings.gemini_api_key:
        log_llm_event(
            "study_assistant",
            "fallback_disabled",
            "textbook" if has_textbook else "llm",
            "GEMINI_API_KEY not configured.",
            user_id,
        )
        fallback_msg = (
            textbook_excerpt.strip()
            if has_textbook
            else (
                "No matching content was found in the uploaded textbooks/notes for this topic, "
                "and GEMINI_API_KEY is not configured in backend/.env for external LLM fallback. "
                "Ask your administrator to upload the relevant chapter PDF or configure GEMINI_API_KEY."
            )
        )
        return {
            "reply": fallback_msg,
            "source_type": "textbook" if has_textbook else "llm",
            "source_label": "Uploaded textbook / notes" if has_textbook else "LLM fallback unavailable (missing API key)",
            "llm_used": False,
        }

    # Build source-aware prompt
    source_type: SourceType = "hybrid" if has_textbook else "llm"
    source_label = (
        "Combined: Uploaded textbook/notes + Gemini AI"
        if has_textbook
        else "External LLM knowledge (not found in uploaded notes)"
    )

    mode_instructions = {
        "explain": (
            "Explain clearly in simple, student-friendly language with step-by-step points, "
            "a suitable example, and a real-world application."
        ),
        "answer": (
            f"Write a structured model examination answer sized for {max_marks or 5} marks."
        ),
        "revision": "Provide concise bullet-point quick revision notes highlighting key formulas/terms.",
        "questions": "Generate 5 important examination questions with brief model answer outlines.",
    }

    system_instruction = (
        "You are GradeGuide's AI Study Assistant. Never present external knowledge as textbook content. "
        "Be accurate, structured, and student-friendly. Do not assign official exam marks."
    )
    parts = []
    if subject_name:
        parts.append(f"Subject: {subject_name}")
    if semester:
        parts.append(f"Semester: {semester}")
    parts.append(f"Task: {mode_instructions.get(mode, mode_instructions['explain'])}")
    if has_textbook:
        parts.append(f"Uploaded textbook/notes excerpt:\n{textbook_excerpt[:3500]}")
    else:
        parts.append("Note: No sufficient textbook excerpt was found; answer using general academic knowledge.")
    parts.append(f"Student query:\n{question.strip()}")

    try:
        from google import genai  # type: ignore
        from google.genai import types  # type: ignore

        client = genai.Client(api_key=settings.gemini_api_key)
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents="\n\n".join(parts),
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=0.3,
            ),
        )
        reply = (response.text or "").strip()
        log_llm_event("study_assistant", "ok", source_type, f"mode={mode}", user_id)
        return {
            "reply": reply,
            "source_type": source_type,
            "source_label": source_label,
            "llm_used": True,
        }
    except Exception as exc:
        log_llm_event("study_assistant", "error", source_type, str(exc), user_id)
        if has_textbook:
            return {
                "reply": textbook_excerpt.strip(),
                "source_type": "textbook",
                "source_label": "Uploaded textbook / notes (LLM fallback errored)",
                "llm_used": False,
            }
        raise
