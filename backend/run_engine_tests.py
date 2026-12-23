"""Standalone CLI test runner for the independent deterministic evaluation engine.

Usage:
    cd backend
    python run_engine_tests.py
"""

from __future__ import annotations

import json
from pathlib import Path

from engine import QuestionRubric, evaluate_answer_sheet


def main() -> None:
    sample_path = Path(__file__).parent / "tests" / "sample_questions.json"
    data = json.loads(sample_path.read_text(encoding="utf-8"))
    rubrics = [QuestionRubric(**item) for item in data["rubrics"]]

    sample_ocr_cases = [
        (
            "Case A — Strong answer with synonyms",
            """
            Q1. Green plants use solar energy and green pigment to convert CO2 and H2O into sugar and release O2.
            Q2(a). Force equals the change in momentum per unit time, directly proportional to mass and acceleration.
            """,
            0.94,
        ),
        (
            "Case B — Partial answer with missing concepts",
            """
            Q1. Plants use sunlight and chlorophyll to produce glucose.
            Q2(a). Force depends on mass and acceleration.
            """,
            0.89,
        ),
        (
            "Case C — Unclear handwriting flagged for manual review",
            """
            Q1. Plants use sunlght and chlorophyl with carbon dioxide and water to make glucose and oxygen.
            Q2(a). Rate of change of momentum is force.
            """,
            0.52,
        ),
    ]

    for title, text, confidence in sample_ocr_cases:
        print("\n" + "=" * 72)
        print(title)
        print("=" * 72)
        report = evaluate_answer_sheet(rubrics, text, average_ocr_confidence=confidence)
        print(
            f"Total: {report.total_marks_awarded}/{report.total_max_marks} "
            f"({report.percentage}%) | Flagged: {report.has_flagged_answers} | Engine: {report.engine_version}"
        )
        for q in report.question_results:
            print(
                f"  Q{q.question_number}: {q.marks_awarded}/{q.max_marks} "
                f"[{q.highlight_color.upper()} / {q.status}] "
                f"(deductions={q.deductions_total}, flagged={q.flagged_for_review})"
            )
            if q.flag_reasons:
                print(f"    Flags: {'; '.join(q.flag_reasons)}")
            if q.missing_concepts:
                print(
                    f"    Missing: {', '.join(c.concept_label for c in q.missing_concepts)}"
                )
            if q.incorrect_concepts:
                print(
                    f"    Incorrect: {', '.join(c.concept_label for c in q.incorrect_concepts)}"
                )


if __name__ == "__main__":
    main()
