"""Deterministic question-number and answer segmentation from raw OCR text."""

from __future__ import annotations

import re
from typing import Optional

from .models import OCRWord, SegmentedAnswer
from .normalizer import normalize_question_number

# Matches common handwritten exam answer headers at the start of a line:
# Examples: "Q1.", "Q. 2(a):", "Question 3)", "Ans 4.", "Answer 5 -", "1.", "2(b)", "(3)"
_QUESTION_HEADER_RE = re.compile(
    r"^\s*(?:"
    r"(?:Q(?:uestion|ues)?|Ans(?:wer)?)\s*\.?\s*(?P<labeled>\d+(?:\s*\([a-zA-Z]{1,3}\)|[a-zA-Z](?=\s*[\.\)\:\-]|\s|$))?)\s*[\.\)\:\-]?"
    r"|(?P<paren>\(\s*\d+(?:\s*[a-zA-Z])?\s*\))\s*[\.\)\:\-]?"
    r"|(?P<plain>\d+(?:\s*\([a-zA-Z]\)|[a-zA-Z])?)\s*[\.\)\:\-]"
    r")\s*(?P<rest>.*)$",
    re.IGNORECASE,
)


def _extract_header(line: str) -> tuple[Optional[str], str]:
    match = _QUESTION_HEADER_RE.match(line)
    if not match:
        return None, line
    raw_num = match.group("labeled") or match.group("paren") or match.group("plain") or ""
    norm_num = normalize_question_number(raw_num)
    if not norm_num:
        return None, line
    rest = (match.group("rest") or "").strip()
    return norm_num, rest


def segment_answers(
    ocr_text: str,
    ocr_words: Optional[list[OCRWord]] = None,
    low_confidence_threshold: float = 0.65,
    default_confidence: Optional[float] = None,
) -> list[SegmentedAnswer]:
    """Split OCR sheet text into ordered (question_number, answer_text, confidence) segments."""
    if not (ocr_text or "").strip():
        return []

    lines = ocr_text.splitlines()
    raw_segments: list[tuple[str, list[str]]] = []
    current_q: Optional[str] = None
    current_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        q_num, rest = _extract_header(stripped)
        if q_num is not None:
            if current_q is not None:
                raw_segments.append((current_q, current_lines))
            current_q = q_num
            current_lines = [rest] if rest else []
        else:
            if current_q is not None:
                current_lines.append(stripped)
            else:
                # Text before any recognized question number is kept under "unnumbered"
                current_q = "unnumbered"
                current_lines = [stripped]

    if current_q is not None:
        raw_segments.append((current_q, current_lines))

    # Merge duplicate question labels (e.g., continued answer on next page)
    merged: dict[str, list[str]] = {}
    order: list[str] = []
    for q_num, seg_lines in raw_segments:
        if q_num not in merged:
            merged[q_num] = []
            order.append(q_num)
        merged[q_num].extend(seg_lines)

    # Index word confidences if available from OCR engine
    word_conf_map: dict[str, list[float]] = {}
    if ocr_words:
        for w in ocr_words:
            key = re.sub(r"[^\w]", "", w.text.lower())
            if key:
                word_conf_map.setdefault(key, []).append(w.confidence)

    results: list[SegmentedAnswer] = []
    for q_num in order:
        answer_text = "\n".join(merged[q_num]).strip()
        conf_values: list[float] = []
        low_words: list[str] = []

        if word_conf_map:
            for token in re.findall(r"\b\w+\b", answer_text):
                key = token.lower()
                if key in word_conf_map and word_conf_map[key]:
                    avg_word_conf = sum(word_conf_map[key]) / len(word_conf_map[key])
                    conf_values.append(avg_word_conf)
                    if avg_word_conf < low_confidence_threshold and token not in low_words:
                        low_words.append(token)

        seg_confidence = (
            round(sum(conf_values) / len(conf_values), 4)
            if conf_values
            else default_confidence
        )

        results.append(
            SegmentedAnswer(
                question_number=q_num,
                raw_text=answer_text,
                ocr_confidence=seg_confidence,
                low_confidence_words=low_words,
            )
        )

    return results
