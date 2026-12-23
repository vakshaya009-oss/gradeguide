"""Optional Gemini API Academic Doubt-Solving Chatbot.

STRICT ARCHITECTURAL ISOLATION:
- This module is ONLY used by the `/api/chat` endpoint for student conceptual doubts.
- It is NEVER imported or called by `backend/engine/` or any examination grading flow.
"""

from __future__ import annotations

from typing import Optional

from config import get_settings


class DoubtChatbotUnavailableError(RuntimeError):
    """Raised when GEMINI_API_KEY is not configured or SDK is missing."""


SYSTEM_INSTRUCTION = (
    "You are a helpful academic doubt-solving tutor. Explain textbook concepts clearly, "
    "step-by-step, using analogies and examples. You are strictly NOT an examination grader. "
    "If a student asks you to grade, score, award marks, or evaluate an exam answer sheet, "
    "politely decline and explain that official grading is performed exclusively by the "
    "independent rule-based textbook evaluation engine."
)


def ask_academic_doubt(
    question: str,
    subject_name: Optional[str] = None,
    textbook_context: Optional[str] = None,
) -> str:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise DoubtChatbotUnavailableError(
            "GEMINI_API_KEY is not configured in backend/.env. The optional doubt-solving chatbot is disabled."
        )

    try:
        from google import genai  # type: ignore
        from google.genai import types  # type: ignore
    except ImportError as exc:
        raise DoubtChatbotUnavailableError(
            "google-genai package is not installed. Run `pip install google-genai`."
        ) from exc

    prompt_parts = []
    if subject_name:
        prompt_parts.append(f"Subject: {subject_name}")
    if textbook_context:
        prompt_parts.append(f"Relevant textbook excerpt:\n{textbook_context[:3000]}")
    prompt_parts.append(f"Student doubt:\n{question.strip()}")

    client = genai.Client(api_key=settings.gemini_api_key)
    response = client.models.generate_content(
        model=settings.gemini_model,
        contents="\n\n".join(prompt_parts),
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            temperature=0.3,
        ),
    )
    return (response.text or "").strip()
