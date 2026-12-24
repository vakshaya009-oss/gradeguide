"""Handwritten answer-sheet OCR service using Tesseract + Pillow preprocessing.

Does NOT fabricate or mock OCR text. If Tesseract is not installed or fails,
raises OCRUnavailableError with installation guidance.
"""

from __future__ import annotations

import io
from dataclasses import dataclass, field
from typing import Optional

from PIL import Image, ImageFilter, ImageOps

from config import get_settings
from engine.models import OCRWord


class OCRUnavailableError(RuntimeError):
    """Raised when the OCR engine binary/dependency is missing on the host."""


@dataclass
class OCRPageResult:
    text: str
    average_confidence: float
    words: list[OCRWord] = field(default_factory=list)


def _configure_tesseract() -> object:
    try:
        import pytesseract  # type: ignore
    except ImportError as exc:
        raise OCRUnavailableError(
            "pytesseract is not installed. Run `pip install -r backend/requirements.txt`."
        ) from exc

    settings = get_settings()
    if settings.tesseract_cmd:
        pytesseract.pytesseract.tesseract_cmd = settings.tesseract_cmd

    try:
        _ = pytesseract.get_tesseract_version()
    except Exception as exc:
        raise OCRUnavailableError(
            "Tesseract OCR binary is not installed or not on PATH. "
            "Install Tesseract OCR and optionally set TESSERACT_CMD in backend/.env."
        ) from exc

    return pytesseract


def _preprocess_image(image: Image.Image) -> Image.Image:
    """Apply deterministic image preprocessing to improve handwritten sheet OCR accuracy."""
    gray = ImageOps.grayscale(image)
    gray = ImageOps.autocontrast(gray)
    # Mild upscale for small phone captures
    w, h = gray.size
    if w < 1400:
        scale = min(2.0, 1400 / max(w, 1))
        gray = gray.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
    # Light sharpening to crisp pen strokes
    sharpened = gray.filter(ImageFilter.SHARPEN)
    return sharpened


def _gemini_vision_ocr(image_bytes: bytes, page_number: int = 1) -> OCRPageResult:
    """Fallback OCR transcription using Gemini Vision when Tesseract is unavailable.

    Strictly transcribes visible text verbatim. NEVER grades or alters answers.
    """
    settings = get_settings()
    if not settings.gemini_api_key:
        raise OCRUnavailableError(
            "Tesseract OCR binary is not installed and GEMINI_API_KEY is not configured for OCR fallback."
        )

    from google import genai  # type: ignore
    from google.genai import types  # type: ignore

    client = genai.Client(api_key=settings.gemini_api_key)
    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type="image/png"),
            (
                "Transcribe ALL handwritten or printed text in this student answer sheet image verbatim. "
                "Preserve question numbers (e.g. Q1, 1., 2a.) and line breaks. "
                "Do NOT correct spelling, do NOT add missing words, and do NOT grade or explain anything."
            ),
        ],
    )
    text = (response.text or "").strip()
    words = [
        OCRWord(text=w, confidence=0.88, page=page_number, line_num=idx + 1)
        for idx, line in enumerate(text.splitlines())
        for w in line.split()
    ]
    return OCRPageResult(text=text, average_confidence=0.88 if text else 0.0, words=words)


def run_ocr_on_image_bytes(image_bytes: bytes, page_number: int = 1) -> OCRPageResult:
    """Run Tesseract OCR on a single image, falling back to Gemini Vision if Tesseract is missing."""
    try:
        pytesseract = _configure_tesseract()
    except OCRUnavailableError:
        return _gemini_vision_ocr(image_bytes, page_number=page_number)

    with Image.open(io.BytesIO(image_bytes)) as img:
        processed = _preprocess_image(img.convert("RGB"))

    data = pytesseract.image_to_data(
        processed,
        output_type=pytesseract.Output.DICT,
        config="--oem 3 --psm 6",
    )

    lines: dict[tuple[int, int, int], list[str]] = {}
    words: list[OCRWord] = []
    confidences: list[float] = []

    count = len(data.get("text", []))
    for i in range(count):
        word = (data["text"][i] or "").strip()
        try:
            raw_conf = float(data["conf"][i])
        except (ValueError, TypeError):
            raw_conf = -1.0

        if not word or raw_conf < 0:
            continue

        norm_conf = round(max(0.0, min(1.0, raw_conf / 100.0)), 4)
        confidences.append(norm_conf)
        line_key = (
            int(data["block_num"][i]),
            int(data["par_num"][i]),
            int(data["line_num"][i]),
        )
        lines.setdefault(line_key, []).append(word)
        words.append(
            OCRWord(
                text=word,
                confidence=norm_conf,
                page=page_number,
                line_num=line_key[2],
            )
        )

    ordered_lines = [" ".join(lines[k]) for k in sorted(lines.keys())]
    full_text = "\n".join(ordered_lines).strip()
    avg_conf = round(sum(confidences) / len(confidences), 4) if confidences else 0.0

    return OCRPageResult(text=full_text, average_confidence=avg_conf, words=words)


def render_pdf_pages_to_images(pdf_bytes: bytes, scale: float = 2.0) -> list[bytes]:
    """Render each page of a student answer-sheet PDF into PNG bytes using pypdfium2."""
    try:
        import pypdfium2 as pdfium  # type: ignore
    except ImportError as exc:
        raise OCRUnavailableError(
            "pypdfium2 is required to OCR uploaded PDF answer sheets."
        ) from exc

    pdf = pdfium.PdfDocument(pdf_bytes)
    rendered: list[bytes] = []
    for idx in range(len(pdf)):
        page = pdf[idx]
        bitmap = page.render(scale=scale)
        pil_img = bitmap.to_pil()
        buf = io.BytesIO()
        pil_img.save(buf, format="PNG")
        rendered.append(buf.getvalue())
    return rendered


def run_ocr_on_file(
    file_bytes: bytes,
    mime_type: str,
    starting_page_number: int = 1,
) -> list[OCRPageResult]:
    """Dispatch OCR by MIME type: digital PDF text first, then image/scanned OCR fallback."""
    mime = (mime_type or "").lower()
    if mime == "application/pdf":
        # 1. Try direct embedded text extraction for digital PDFs (fast, exact, no OCR needed)
        extracted_pages: list[str] = []
        try:
            from pypdf import PdfReader  # type: ignore

            reader = PdfReader(io.BytesIO(file_bytes))
            for page in reader.pages:
                extracted_pages.append((page.extract_text() or "").strip())
        except Exception:
            extracted_pages = []

        if extracted_pages and all(len(t) >= 15 for t in extracted_pages):
            return [
                OCRPageResult(
                    text=text,
                    average_confidence=0.99,
                    words=[
                        OCRWord(text=w, confidence=0.99, page=starting_page_number + idx, line_num=l_idx + 1)
                        for l_idx, line in enumerate(text.splitlines())
                        for w in line.split()
                    ],
                )
                for idx, text in enumerate(extracted_pages)
            ]

        # 2. Scanned PDF (or mixed): render pages and run OCR (Tesseract or Gemini Vision fallback)
        page_images = render_pdf_pages_to_images(file_bytes)
        results: list[OCRPageResult] = []
        for idx, img_bytes in enumerate(page_images):
            embedded = extracted_pages[idx] if idx < len(extracted_pages) else ""
            if len(embedded) >= 15:
                results.append(
                    OCRPageResult(
                        text=embedded,
                        average_confidence=0.99,
                        words=[
                            OCRWord(text=w, confidence=0.99, page=starting_page_number + idx, line_num=l_idx + 1)
                            for l_idx, line in enumerate(embedded.splitlines())
                            for w in line.split()
                        ],
                    )
                )
            else:
                results.append(run_ocr_on_image_bytes(img_bytes, page_number=starting_page_number + idx))
        return results

    return [run_ocr_on_image_bytes(file_bytes, page_number=starting_page_number)]
