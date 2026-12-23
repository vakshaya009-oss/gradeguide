"""Generate an idempotent SQL seed file for GPREC Scheme-2023 II Year CSE (AI & ML)."""

from __future__ import annotations

import re
import sys
from pathlib import Path

from pypdf import PdfReader

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from scripts.import_gprec_qbank import build_concepts

ANSWERS_PDF = Path(
    r"C:\Users\Dell\.gemini\antigravity\brain\9707c41d-0d22-4fed-b754-b1976c05368c\.user_uploaded\media_1798032659728_c083cf1e.pdf"
)

SUBJECT_NAME = "II Year CSE (AI&ML) — AI, ML, ADSAA & DMGT"
SUBJECT_CODE = "GPREC-AIML-II"
EXAM_TITLE = "GPREC 2023 II Year Model Solutions — AI&ML"
EXAM_CODE = "AIML-II-S23"

# Exact marks from the accompanying Academic Question Bank PDF
MARKS_BY_Q = {
    "Q1.1": 5.0,
    "Q1.5": 5.0,
}

UNIT_TITLES = {
    1: "Unit 1: Introduction to AI, Intelligent Agents & Algorithm Analysis",
    2: "Unit 2: Searching Strategies, Game Playing & Graph Algorithms",
    3: "Unit 3: Knowledge Representation, Logic & Reasoning Under Uncertainty",
    4: "Unit 4: First-Order Logic, Machine Learning Paradigms & Classification",
    5: "Unit 5: Expert Systems, Clustering Algorithms & Advanced Optimization",
}


def esc(s: str) -> str:
    return s.replace("'", "''")


def parse_model_answers(pdf_path: Path) -> list[dict]:
    reader = PdfReader(str(pdf_path))
    items: list[dict] = []
    q_re = re.compile(r"^(Q(\d+)\.(\d+))\s+Model Answer:\s*(.+)$")

    current: dict | None = None

    def flush() -> None:
        nonlocal current
        if current:
            current["reference_answer"] = " ".join(current["lines"]).strip()
            del current["lines"]
            items.append(current)
            current = None

    for page_idx, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        for raw_line in text.splitlines():
            line = raw_line.strip()
            if not line:
                continue
            if (
                line.startswith("GPRECT - CSE(AI&ML)")
                or line.startswith("Page ")
                or line.startswith("UNIT ")
                or line.startswith("Figure 1:")
            ):
                continue

            m = q_re.match(line)
            if m:
                flush()
                qnum = m.group(1)
                unum = int(m.group(2))
                title = m.group(4).strip()
                current = {
                    "question_number": qnum,
                    "unit_number": unum,
                    "question_text": title,
                    "lines": [],
                    "page_number": page_idx,
                    "max_marks": MARKS_BY_Q.get(qnum, 10.0),
                }
                continue

            if current is not None:
                current["lines"].append(line)

    flush()
    return items


def main() -> None:
    items = parse_model_answers(ANSWERS_PDF)
    print(f"Parsed {len(items)} solutions across {len({i['unit_number'] for i in items})} units.")
    out = BACKEND_DIR.parent / "supabase" / "seed_gprec_ii_year_aiml.sql"

    lines = [
        "-- ============================================================================",
        "-- GradeGuide: GPREC Scheme-2023 II Year CSE (AI & ML) Model Solutions & Rubrics",
        f"-- 1 subject | 5 units | {len(items)} solutions (Q1.1 - Q5.5)",
        "-- Safe to re-run (idempotent). Paste and run in the Supabase SQL Editor.",
        "-- ============================================================================",
        "BEGIN;",
        "",
        "DO $$",
        "DECLARE",
        "  v_subject_id uuid;",
        "  v_exam_id uuid;",
        "  v_chapter_id uuid;",
        "  v_question_id uuid;",
        "BEGIN",
        f"  INSERT INTO public.subjects (name, code, grade_level, description) "
        f"VALUES ('{esc(SUBJECT_NAME)}', '{SUBJECT_CODE}', 'II B.Tech (GPREC Scheme 2023)', "
        f"'Master model solutions covering AI, ML, ADSAA, DMGT & Logic.') "
        f"ON CONFLICT (name) DO NOTHING;",
        f"  SELECT id INTO v_subject_id FROM public.subjects WHERE name = '{esc(SUBJECT_NAME)}';",
        f"  SELECT id INTO v_exam_id FROM public.examinations "
        f"WHERE subject_id = v_subject_id AND title = '{esc(EXAM_TITLE)}';",
        "  IF v_exam_id IS NULL THEN",
        f"    INSERT INTO public.examinations (subject_id, title, exam_code, description, passing_percentage, is_published) "
        f"VALUES (v_subject_id, '{esc(EXAM_TITLE)}', '{EXAM_CODE}', "
        f"'25 verified model solutions (Q1.1–Q5.5) with deterministic rubrics.', 40.0, true) "
        f"RETURNING id INTO v_exam_id;",
        "  END IF;",
    ]

    for unum in sorted(UNIT_TITLES):
        utitle = UNIT_TITLES[unum]
        lines.append(
            f"  INSERT INTO public.chapters (subject_id, chapter_number, title) "
            f"VALUES (v_subject_id, {unum}, '{esc(utitle)}') "
            f"ON CONFLICT (subject_id, chapter_number) DO NOTHING;"
        )
        lines.append(
            f"  SELECT id INTO v_chapter_id FROM public.chapters "
            f"WHERE subject_id = v_subject_id AND chapter_number = {unum};"
        )
        for it in [x for x in items if x["unit_number"] == unum]:
            qnum = it["question_number"]
            qtxt = esc(it["question_text"])
            rtxt = esc(it["reference_answer"])
            exc = esc(f"GPREC CSE(AI&ML) S-23 Master Answer Scripts (Page {it['page_number']})")
            pg = it["page_number"]
            mm = it["max_marks"]
            lines.append(
                f"  SELECT id INTO v_question_id FROM public.exam_questions "
                f"WHERE examination_id = v_exam_id AND question_number = '{qnum}';"
            )
            lines.append("  IF v_question_id IS NULL THEN")
            lines.append(
                f"    INSERT INTO public.exam_questions "
                f"(examination_id, subject_id, chapter_id, question_number, question_text, reference_answer, "
                f"textbook_excerpt, textbook_page_start, textbook_page_end, max_marks, is_verified) "
                f"VALUES (v_exam_id, v_subject_id, v_chapter_id, '{qnum}', '{qtxt}', '{rtxt}', "
                f"'{exc}', {pg}, {pg}, {mm}, true) RETURNING id INTO v_question_id;"
            )
            for c in build_concepts(it["question_text"], it["reference_answer"], mm):
                cl = esc(c["concept_label"])
                cd = esc(c["description"])
                kws = ", ".join("'" + esc(k) + "'" for k in c["expected_keywords"])
                mand = "true" if c["is_mandatory"] else "false"
                lines.append(
                    f"    INSERT INTO public.rubric_concepts "
                    f"(question_id, concept_label, description, expected_keywords, accepted_synonyms, "
                    f"incorrect_indicators, marks_allocated, missing_deduction, incorrect_deduction, "
                    f"is_mandatory, match_mode, min_keyword_matches, order_index) "
                    f"VALUES (v_question_id, '{cl}', '{cd}', ARRAY[{kws}]::text[], '{{}}'::jsonb, "
                    f"ARRAY[]::text[], {c['marks_allocated']}, {c['missing_deduction']}, 0.0, "
                    f"{mand}, 'any', 1, {c['order_index']});"
                )
            lines.append("  END IF;")
        lines.append("")

    lines.append("END $$;")
    lines.append("COMMIT;")
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote {out} ({len(lines)} lines, {out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
