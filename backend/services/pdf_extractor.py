"""PDF textbook content extraction with page numbers and basic chapter/topic heading detection."""

from __future__ import annotations

import io
import re
from dataclasses import dataclass
from typing import Optional

from pypdf import PdfReader

_HEADING_RE = re.compile(
    r"^(?:chapter|unit|section|topic|lesson)\s+\d+[\.\:\-\s].*$",
    re.IGNORECASE,
)


@dataclass
class ExtractedPage:
    page_number: int
    content: str
    detected_heading: Optional[str]
    word_count: int


def _detect_heading(text: str) -> Optional[str]:
    for line in (text or "").splitlines()[:12]:
        stripped = line.strip()
        if not stripped:
            continue
        if _HEADING_RE.match(stripped):
            return stripped[:200]
        if len(stripped) <= 90 and stripped.isupper() and any(c.isalpha() for c in stripped):
            return stripped
    return None


def extract_textbook_pdf(pdf_bytes: bytes) -> list[ExtractedPage]:
    """Extract clean page-indexed text from a textbook PDF byte payload.

    Tries pdfplumber first (better layout fidelity), falls back to pypdf.
    """
    if not pdf_bytes:
        raise ValueError("Uploaded PDF payload is empty.")

    pages: list[ExtractedPage] = []

    try:
        import pdfplumber  # type: ignore

        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            for idx, page in enumerate(pdf.pages, start=1):
                raw = (page.extract_text() or "").strip()
                words = len(raw.split()) if raw else 0
                pages.append(
                    ExtractedPage(
                        page_number=idx,
                        content=raw,
                        detected_heading=_detect_heading(raw),
                        word_count=words,
                    )
                )
        if pages:
            return pages
    except Exception:
        pages = []

    reader = PdfReader(io.BytesIO(pdf_bytes))
    for idx, page in enumerate(reader.pages, start=1):
        raw = (page.extract_text() or "").strip()
        words = len(raw.split()) if raw else 0
        pages.append(
            ExtractedPage(
                page_number=idx,
                content=raw,
                detected_heading=_detect_heading(raw),
                word_count=words,
            )
        )
    return pages
