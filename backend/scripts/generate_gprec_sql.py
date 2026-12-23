"""Generate an idempotent SQL seed file for the GPREC Scheme 2023 I B.Tech Question Bank."""

from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from scripts.import_gprec_qbank import ANSWERS_PDF, KNOWN_SUBJECTS, build_concepts, parse_answers_pdf


def esc(s: str) -> str:
    return s.replace("'", "''")


def main() -> None:
    items = parse_answers_pdf(ANSWERS_PDF)
    units_count = len({(i["subject"], i["unit_number"]) for i in items})
    out = BACKEND_DIR.parent / "supabase" / "seed_gprec_qbank.sql"

    lines = [
        "-- ============================================================================",
        "-- GradeGuide: GPREC Scheme 2023 I B.Tech Question Bank & Deterministic Rubrics",
        f"-- {len(KNOWN_SUBJECTS)} subjects | {units_count} units | {len(items)} Q&As",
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
    ]

    for name, code in KNOWN_SUBJECTS:
        ename = f"GPREC 2023 Question Bank — {code}"
        desc = f"Theory syllabus for {name} (CSE, CSM, CSD & CSB)."
        lines.append(
            f"  INSERT INTO public.subjects (name, code, grade_level, description) "
            f"VALUES ('{esc(name)}', '{code}', 'I B.Tech (GPREC Scheme 2023)', '{esc(desc)}') "
            f"ON CONFLICT (name) DO NOTHING;"
        )
        lines.append(f"  SELECT id INTO v_subject_id FROM public.subjects WHERE name = '{esc(name)}';")
        lines.append(
            f"  SELECT id INTO v_exam_id FROM public.examinations "
            f"WHERE subject_id = v_subject_id AND title = '{esc(ename)}';"
        )
        lines.append("  IF v_exam_id IS NULL THEN")
        lines.append(
            f"    INSERT INTO public.examinations (subject_id, title, exam_code, description, passing_percentage, is_published) "
            f"VALUES (v_subject_id, '{esc(ename)}', '{code}-QB2023', "
            f"'Unit-wise practice question bank with approved deterministic rubrics.', 40.0, true) "
            f"RETURNING id INTO v_exam_id;"
        )
        lines.append("  END IF;")

        subj_items = [it for it in items if it["subject"] == name]
        units = sorted({(it["unit_number"], it["unit_title"]) for it in subj_items})
        for unum, utitle in units:
            ftitle = f"Unit {unum}: {utitle}"
            lines.append(
                f"  INSERT INTO public.chapters (subject_id, chapter_number, title) "
                f"VALUES (v_subject_id, {unum}, '{esc(ftitle)}') "
                f"ON CONFLICT (subject_id, chapter_number) DO NOTHING;"
            )
            lines.append(
                f"  SELECT id INTO v_chapter_id FROM public.chapters "
                f"WHERE subject_id = v_subject_id AND chapter_number = {unum};"
            )
            for it in [x for x in subj_items if x["unit_number"] == unum]:
                qnum = it["question_number"]
                qtxt = esc(it["question_text"])
                rtxt = esc(it["reference_answer"])
                exc = esc(f"GPREC I B.Tech Comprehensive Answers (Page {it['page_number']})")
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
