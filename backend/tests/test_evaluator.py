"""Unit tests for the independent deterministic textbook-based evaluation engine.

Run with:
    pytest backend/tests/test_evaluator.py -v
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from engine import (
    ENGINE_VERSION,
    OCRWord,
    QuestionRubric,
    evaluate_answer_sheet,
    evaluate_question_answer,
    segment_answers,
)

SAMPLE_FILE = Path(__file__).parent / "sample_questions.json"


@pytest.fixture
def sample_rubrics() -> list[QuestionRubric]:
    data = json.loads(SAMPLE_FILE.read_text(encoding="utf-8"))
    return [QuestionRubric(**item) for item in data["rubrics"]]


def test_full_marks_exact_and_synonym_matching(sample_rubrics: list[QuestionRubric]) -> None:
    bio = sample_rubrics[0]
    answer = (
        "Photosynthesis happens when green plants use solar energy and green pigment "
        "to convert CO2 and H2O into sugar and release O2."
    )
    res = evaluate_question_answer(bio, answer, ocr_confidence=0.95)
    assert res.marks_awarded == 5.0
    assert res.max_marks == 5.0
    assert res.status == "correct"
    assert res.highlight_color == "green"
    assert res.flagged_for_review is False
    assert res.engine_version == ENGINE_VERSION
    assert len(res.missing_concepts) == 0
    assert len(res.rule_trace) >= 3


def test_partial_marks_for_missing_concepts(sample_rubrics: list[QuestionRubric]) -> None:
    bio = sample_rubrics[0]
    # Mentions sunlight & chlorophyll + glucose, omits water/CO2 & oxygen
    answer = "Plants absorb sunlight using chlorophyll to make glucose."
    res = evaluate_question_answer(bio, answer, ocr_confidence=0.91)
    assert 0.0 < res.marks_awarded < 5.0
    assert res.marks_awarded == 2.5  # 1.5 full + 1.0 partial (50% of 2.0)
    assert res.status == "partial"
    assert res.highlight_color == "yellow"
    assert len(res.missing_concepts) >= 1


def test_incorrect_concept_deduction_and_floor(sample_rubrics: list[QuestionRubric]) -> None:
    bio = sample_rubrics[0]
    # Pure misconception with no valid expected keywords -> score floored at 0.0
    answer = "It occurs only at night and uses moonlight."
    res = evaluate_question_answer(bio, answer, ocr_confidence=0.90)
    assert res.marks_awarded == 0.0  # Clamped at floor 0.0
    assert res.deductions_total > 0.0
    assert len(res.incorrect_concepts) >= 1


def test_conflicting_keyword_and_misconception_flags_ambiguous(sample_rubrics: list[QuestionRubric]) -> None:
    phy = sample_rubrics[1]
    # Contains expected terms AND an explicit incorrect phrase -> flagged yellow for manual review
    answer = "It says force is inversely proportional to force and force equals mass divided by acceleration."
    res = evaluate_question_answer(phy, answer, ocr_confidence=0.90)
    assert res.flagged_for_review is True
    assert res.highlight_color == "yellow"
    assert res.deductions_total > 0.0
    assert len(res.incorrect_concepts) >= 1


def test_negation_prevents_false_positive_match(sample_rubrics: list[QuestionRubric]) -> None:
    bio = sample_rubrics[0]
    answer = "Plants do not use sunlight and do not contain chlorophyll. They make nothing."
    res = evaluate_question_answer(bio, answer, ocr_confidence=0.92)
    assert res.marks_awarded == 0.0
    assert res.flagged_for_review is False or res.status in {"incorrect", "uncertain"}
    assert len(res.incorrect_concepts) >= 1


def test_low_ocr_confidence_flags_manual_review(sample_rubrics: list[QuestionRubric]) -> None:
    bio = sample_rubrics[0]
    answer = "Plants use sunlight and chlorophyll with carbon dioxide and water to produce glucose and oxygen."
    res = evaluate_question_answer(
        bio,
        answer,
        ocr_confidence=0.48,
        low_confidence_words=["chlorophyll", "glucose"],
    )
    assert res.flagged_for_review is True
    assert res.status == "uncertain"
    assert res.highlight_color == "yellow"
    assert any("OCR" in r for r in res.flag_reasons)


def test_empty_answer_scores_zero_and_flags(sample_rubrics: list[QuestionRubric]) -> None:
    phy = sample_rubrics[1]
    res = evaluate_question_answer(phy, "", ocr_confidence=0.95)
    assert res.marks_awarded == 0.0
    assert res.highlight_color == "red"
    assert res.flagged_for_review is True
    assert len(res.missing_concepts) == len(phy.concepts)


def test_question_segmentation_formats() -> None:
    ocr_sheet = """
    Q1. Photosynthesis uses sunlight and chlorophyll.
    Water and carbon dioxide form glucose and oxygen.

    Ans 2(a): Rate of change of momentum equals applied force.
    It is directly proportional to mass and acceleration.
    """
    segs = segment_answers(ocr_sheet, default_confidence=0.88)
    assert len(segs) == 2
    assert segs[0].question_number == "1"
    assert "sunlight" in segs[0].raw_text
    assert segs[1].question_number == "2a"
    assert "momentum" in segs[1].raw_text


def test_full_answer_sheet_deterministic_repeatability(sample_rubrics: list[QuestionRubric]) -> None:
    ocr_sheet = """
    Q1. Green plants absorb sunlight via chlorophyll and combine carbon dioxide and water to make glucose and oxygen.
    Q2(a). Force is the rate of change of momentum, directly proportional to mass and acceleration.
    """
    words = [OCRWord(text=w, confidence=0.93) for w in ocr_sheet.split()]
    report_a = evaluate_answer_sheet(sample_rubrics, ocr_sheet, ocr_words=words)
    report_b = evaluate_answer_sheet(sample_rubrics, ocr_sheet, ocr_words=words)

    assert report_a.model_dump() == report_b.model_dump()
    assert report_a.total_marks_awarded == 9.0
    assert report_a.total_max_marks == 9.0
    assert report_a.percentage == 100.0
    assert report_a.has_flagged_answers is False


def test_missing_deduction_applied_for_omitted_concept(sample_rubrics: list[QuestionRubric]) -> None:
    phy = sample_rubrics[1]
    # Matches concept 2b (2.0 marks) but misses 2a which has missing_deduction = 0.5
    answer = "It is directly proportional to mass and acceleration."
    res = evaluate_question_answer(phy, answer, ocr_confidence=0.92)
    assert res.deductions_total == 0.5
    assert res.marks_awarded == 1.5
    assert res.chapter_reference == "Chapter 9: Force and Laws of Motion"
    assert res.textbook_page_reference == "p. 119"
