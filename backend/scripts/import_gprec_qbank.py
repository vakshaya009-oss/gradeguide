"""Idempotent importer for GPREC Scheme 2023 I B.Tech Question Bank & Answers PDF.

Zero-LLM deterministic keyword/concept extraction for rubric_concepts.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Any

from pypdf import PdfReader

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.supabase_client import get_supabase_admin

ANSWERS_PDF = Path(
    r"C:\Users\Dell\.gemini\antigravity\brain\9707c41d-0d22-4fed-b754-b1976c05368c\.user_uploaded\media_1798023185184_1d8a9d72.pdf"
)

KNOWN_SUBJECTS = [
    ("Linear Algebra & Calculus", "GPREC-LAC"),
    ("Introduction to Programming (C)", "GPREC-IPC"),
    ("Engineering Physics", "GPREC-PHY"),
    ("Chemistry", "GPREC-CHM"),
    ("Basic Civil & Mechanical Engineering", "GPREC-BCME"),
    ("Differential Equations & Vector Calculus", "GPREC-DEVC"),
    ("Communicative English", "GPREC-ENG"),
    ("Engineering Graphics", "GPREC-EG"),
    ("Data Structures", "GPREC-DS"),
    ("Basic Electrical & Electronics Engineering", "GPREC-BEEE"),
]
SUBJECT_CODES = {name: code for name, code in KNOWN_SUBJECTS}
SUBJECT_NAMES = {name for name, _ in KNOWN_SUBJECTS}

STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "where",
    "while", "of", "in", "on", "at", "to", "for", "with", "by", "from", "as",
    "is", "are", "was", "were", "be", "been", "being", "have", "has", "had",
    "do", "does", "did", "can", "could", "will", "would", "shall", "should",
    "may", "might", "must", "that", "this", "these", "those", "it", "its",
    "they", "them", "their", "we", "our", "you", "your", "he", "she", "which",
    "who", "whom", "into", "onto", "than", "also", "such", "each", "both",
    "more", "most", "other", "some", "any", "all", "no", "not", "only", "very",
    "two", "one", "three", "four", "first", "second", "between", "through",
    "used", "using", "use", "uses", "given", "give", "gives", "make", "makes",
    "made", "form", "forms", "called", "known", "shows", "show", "depends",
    "depend", "typically", "generally", "usually", "commonly", "include",
    "includes", "including", "example", "examples", "syllabus", "unit",
}


def extract_keywords(text: str, limit: int = 8) -> list[str]:
    """Deterministically extract domain keywords from text without any LLM."""
    cleaned = re.sub(r"[^A-Za-z0-9\- ]+", " ", text)
    words = cleaned.split()
    seen: set[str] = set()
    keywords: list[str] = []
    for w in words:
        wl = w.lower().strip("-")
        if len(wl) < 4 or wl in STOPWORDS or wl.isdigit():
            continue
        if wl in seen:
            continue
        seen.add(wl)
        keywords.append(wl)
        if len(keywords) >= limit:
            break
    return keywords or ["concept"]


def build_concepts(question_text: str, answer_text: str, max_marks: float) -> list[dict[str, Any]]:
    """Split a reference answer deterministically into 2-3 weighted rubric concepts."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", answer_text.strip()) if s.strip()]
    if len(sentences) <= 1:
        kws = extract_keywords(answer_text, limit=6)
        return [
            {
                "concept_label": "Core Definition / Concept",
                "description": answer_text[:240],
                "expected_keywords": kws,
                "accepted_synonyms": {},
                "incorrect_indicators": [],
                "marks_allocated": max_marks,
                "missing_deduction": round(max_marks * 0.5, 2),
                "incorrect_deduction": 0.0,
                "is_mandatory": True,
                "match_mode": "any",
                "min_keyword_matches": 1,
                "order_index": 0,
            }
        ]

    # Group into 2 concepts for concise answers or 3 for longer answers
    target_groups = 3 if len(sentences) >= 3 and max_marks >= 5.0 else 2
    groups: list[str] = []
    chunk_size = max(1, (len(sentences) + target_groups - 1) // target_groups)
    for i in range(0, len(sentences), chunk_size):
        groups.append(" ".join(sentences[i : i + chunk_size]))
    if len(groups) > target_groups:
        groups[target_groups - 1] = " ".join(groups[target_groups - 1 :])
        groups = groups[:target_groups]

    base_mark = round(max_marks / len(groups), 2)
    concepts: list[dict[str, Any]] = []
    for idx, grp in enumerate(groups):
        alloc = base_mark if idx < len(groups) - 1 else round(max_marks - base_mark * (len(groups) - 1), 2)
        kws = extract_keywords(grp, limit=6)
        label = (
            "Core Concept / Definition"
            if idx == 0
            else ("Key Mechanism / Explanation" if idx == 1 else "Application / Details")
        )
        concepts.append(
            {
                "concept_label": label,
                "description": grp[:240],
                "expected_keywords": kws,
                "accepted_synonyms": {},
                "incorrect_indicators": [],
                "marks_allocated": alloc,
                "missing_deduction": round(alloc * 0.5, 2),
                "incorrect_deduction": 0.0,
                "is_mandatory": idx == 0,
                "match_mode": "any",
                "min_keyword_matches": 1,
                "order_index": idx,
            }
        )
    return concepts


def parse_answers_pdf(pdf_path: Path) -> list[dict[str, Any]]:
    """Parse all subjects, units, and Q&As from the GPREC Comprehensive Answers PDF."""
    reader = PdfReader(str(pdf_path))
    items: list[dict[str, Any]] = []

    current_subject: str | None = None
    current_unit_num: int | None = None
    current_unit_title: str | None = None
    current_q: dict[str, Any] | None = None

    unit_re = re.compile(r"^Unit\s+(\d+):\s+(.+)$")
    q_re = re.compile(r"^Q(\d+)\.\s+(.+)$")

    def flush_q() -> None:
        nonlocal current_q
        if current_q and current_subject and current_unit_num is not None:
            current_q["reference_answer"] = " ".join(current_q["answer_lines"]).strip()
            current_q["question_text"] = current_q["question_text"].strip()
            del current_q["answer_lines"]
            items.append(current_q)
        current_q = None

    for page_idx, page in enumerate(reader.pages, start=1):
        if page_idx == 1:
            continue  # cover page
        text = page.extract_text() or ""
        for raw_line in text.splitlines():
            line = raw_line.strip()
            if not line:
                continue
            if line.startswith("GPREC Scheme 2023 | I B.Tech | Theory syllabus only"):
                continue

            if line in SUBJECT_NAMES:
                flush_q()
                current_subject = line
                current_unit_num = None
                current_unit_title = None
                continue

            um = unit_re.match(line)
            if um:
                flush_q()
                current_unit_num = int(um.group(1))
                current_unit_title = um.group(2).strip()
                continue

            qm = q_re.match(line)
            if qm and current_subject and current_unit_num is not None:
                flush_q()
                q_num_local = int(qm.group(1))
                current_q = {
                    "subject": current_subject,
                    "unit_number": current_unit_num,
                    "unit_title": current_unit_title or f"Unit {current_unit_num}",
                    "question_number": f"U{current_unit_num}Q{q_num_local}",
                    "question_text": qm.group(2).strip(),
                    "answer_lines": [],
                    "page_number": page_idx,
                    "max_marks": 5.0 if q_num_local == 2 else 2.0,
                }
                continue

            if current_q is not None:
                if not current_q["answer_lines"] and not current_q["question_text"].endswith(("?", ".")):
                    current_q["question_text"] += " " + line
                else:
                    current_q["answer_lines"].append(line)

    flush_q()
    return items


def import_to_supabase(items: list[dict[str, Any]]) -> None:
    sb = get_supabase_admin()

    subject_ids: dict[str, str] = {}
    exam_ids: dict[str, str] = {}
    chapter_ids: dict[tuple[str, int], str] = {}

    # 1. Upsert subjects & examinations
    for name, code in KNOWN_SUBJECTS:
        existing = sb.table("subjects").select("id").eq("name", name).maybe_single().execute()
        if existing and existing.data:
            sid = existing.data["id"]
        else:
            res = sb.table("subjects").insert(
                {
                    "name": name,
                    "code": code,
                    "grade_level": "I B.Tech (GPREC Scheme 2023)",
                    "description": f"Theory syllabus for {name} (CSE, CSM, CSD & CSB).",
                }
            ).execute()
            sid = res.data[0]["id"]
        subject_ids[name] = sid

        exam_title = f"GPREC 2023 Question Bank — {code}"
        ex = (
            sb.table("examinations")
            .select("id")
            .eq("subject_id", sid)
            .eq("title", exam_title)
            .maybe_single()
            .execute()
        )
        if ex and ex.data:
            eid = ex.data["id"]
        else:
            res = sb.table("examinations").insert(
                {
                    "subject_id": sid,
                    "title": exam_title,
                    "exam_code": f"{code}-QB2023",
                    "description": "Unit-wise practice question bank with approved deterministic rubrics.",
                    "passing_percentage": 40.0,
                    "is_published": True,
                }
            ).execute()
            eid = res.data[0]["id"]
        exam_ids[name] = eid

    # 2. Upsert chapters (units)
    seen_units = {(it["subject"], it["unit_number"]): it["unit_title"] for it in items}
    for (subj, unum), utitle in sorted(seen_units.items()):
        sid = subject_ids[subj]
        ch = (
            sb.table("chapters")
            .select("id")
            .eq("subject_id", sid)
            .eq("chapter_number", unum)
            .maybe_single()
            .execute()
        )
        if ch and ch.data:
            cid = ch.data["id"]
        else:
            res = sb.table("chapters").insert(
                {
                    "subject_id": sid,
                    "chapter_number": unum,
                    "title": f"Unit {unum}: {utitle}",
                }
            ).execute()
            cid = res.data[0]["id"]
        chapter_ids[(subj, unum)] = cid

    # 3. Upsert exam_questions & rubric_concepts
    inserted_q = 0
    skipped_q = 0
    inserted_c = 0
    for it in items:
        sid = subject_ids[it["subject"]]
        eid = exam_ids[it["subject"]]
        cid = chapter_ids[(it["subject"], it["unit_number"])]

        existing_q = (
            sb.table("exam_questions")
            .select("id")
            .eq("examination_id", eid)
            .eq("question_number", it["question_number"])
            .maybe_single()
            .execute()
        )
        if existing_q and existing_q.data:
            skipped_q += 1
            continue

        q_res = sb.table("exam_questions").insert(
            {
                "examination_id": eid,
                "subject_id": sid,
                "chapter_id": cid,
                "question_number": it["question_number"],
                "question_text": it["question_text"],
                "reference_answer": it["reference_answer"],
                "textbook_excerpt": f"GPREC I B.Tech Comprehensive Answers (Page {it['page_number']})",
                "textbook_page_start": it["page_number"],
                "textbook_page_end": it["page_number"],
                "max_marks": it["max_marks"],
                "is_verified": True,
            }
        ).execute()
        qid = q_res.data[0]["id"]
        inserted_q += 1

        concepts = build_concepts(it["question_text"], it["reference_answer"], it["max_marks"])
        for c in concepts:
            c["question_id"] = qid
        sb.table("rubric_concepts").insert(concepts).execute()
        inserted_c += len(concepts)

    print(
        f"Done! Subjects: {len(subject_ids)} | Units: {len(chapter_ids)} | "
        f"Questions inserted: {inserted_q}, skipped (already existed): {skipped_q} | "
        f"Rubric concepts inserted: {inserted_c}"
    )


if __name__ == "__main__":
    if not ANSWERS_PDF.exists():
        print(f"PDF not found: {ANSWERS_PDF}", file=sys.stderr)
        sys.exit(1)
    parsed = parse_answers_pdf(ANSWERS_PDF)
    subjects_found = len({x["subject"] for x in parsed})
    units_found = len({(x["subject"], x["unit_number"]) for x in parsed})
    print(f"Parsed {subjects_found} subjects, {units_found} units, {len(parsed)} Q&As.")
    import_to_supabase(parsed)
