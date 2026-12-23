"""Independent Textbook-Based Rule-Driven Answer Evaluation Engine.

STRICT GUARANTEE:
- 100% deterministic rule evaluation.
- ZERO LLM / Gemini / OpenAI / generative AI calls anywhere in this engine.
- Every mark awarded or deducted is recorded in `rule_trace`.
"""

from __future__ import annotations

from typing import Optional

from .matcher import match_concept
from .models import (
    AnswerStatus,
    ConceptMatchResult,
    ENGINE_VERSION,
    ExamEvaluationReport,
    HighlightColor,
    OCRWord,
    QuestionEvaluationResult,
    QuestionRubric,
    RuleTraceEntry,
    SegmentedAnswer,
)
from .normalizer import count_content_words, normalize_question_number
from .segmenter import segment_answers


def evaluate_question_answer(
    rubric: QuestionRubric,
    student_answer: str,
    ocr_confidence: Optional[float] = None,
    low_confidence_words: Optional[list[str]] = None,
) -> QuestionEvaluationResult:
    """Deterministically score a single student answer against a verified textbook rubric."""
    rules = rubric.marking_rules
    clean_answer = (student_answer or "").strip()
    trace: list[RuleTraceEntry] = []
    flag_reasons: list[str] = []

    # 1. Check empty / unattempted answer
    if not clean_answer:
        flag_reasons.append("No extracted answer found for this question number.")
        missing_all = [
            ConceptMatchResult(
                concept_id=c.id,
                concept_label=c.concept_label,
                marks_allocated=c.marks_allocated,
                marks_awarded=0.0,
                missing_deduction_applied=0.0,
                status="missing",
                missing_keywords=list(c.expected_keywords),
                is_mandatory=c.is_mandatory,
                reason="Answer not provided.",
            )
            for c in sorted(rubric.concepts, key=lambda x: x.order_index)
        ]
        trace.append(
            RuleTraceEntry(
                step="blank_check",
                rule="unattempted_zero_score",
                delta=0.0,
                running_total=0.0,
                detail="Extracted answer is empty. Score set to 0.",
            )
        )
        return QuestionEvaluationResult(
            question_id=rubric.question_id,
            question_number=rubric.question_number,
            question_text=rubric.question_text,
            extracted_answer="",
            ocr_confidence=ocr_confidence,
            marks_awarded=0.0,
            max_marks=rubric.max_marks,
            deductions_total=0.0,
            status="incorrect",
            highlight_color="red",
            matched_concepts=[],
            missing_concepts=missing_all,
            incorrect_concepts=[],
            rule_trace=trace,
            flagged_for_review=True,
            flag_reasons=flag_reasons,
            textbook_reference_answer=rubric.reference_answer,
            chapter_reference=rubric.chapter_reference,
            textbook_page_reference=rubric.textbook_page_reference,
            engine_version=ENGINE_VERSION,
        )

    # 2. Check OCR handwriting clarity threshold
    if ocr_confidence is not None and ocr_confidence < rules.min_ocr_confidence_threshold:
        flag_reasons.append(
            f"Low OCR handwriting confidence ({ocr_confidence:.2f} < threshold {rules.min_ocr_confidence_threshold:.2f})."
        )
    if low_confidence_words:
        flag_reasons.append(
            f"Unclear handwritten word(s): {', '.join(low_confidence_words[:8])}."
        )

    # 3. Check minimum answer length rule
    word_count = count_content_words(clean_answer)
    if rules.min_word_count > 0 and word_count < rules.min_word_count:
        flag_reasons.append(
            f"Answer is unusually short ({word_count} content word(s) < minimum {rules.min_word_count})."
        )

    # 4. Evaluate each configured concept deterministically
    ordered_concepts = sorted(rubric.concepts, key=lambda c: c.order_index)
    matched_concepts: list[ConceptMatchResult] = []
    missing_concepts: list[ConceptMatchResult] = []
    incorrect_concepts: list[ConceptMatchResult] = []

    raw_score = 0.0
    total_deductions = 0.0
    mandatory_failed = False
    ambiguous_found = False

    for concept in ordered_concepts:
        result = match_concept(concept, clean_answer, rules)

        if result.status == "matched":
            matched_concepts.append(result)
            raw_score += result.marks_awarded
            trace.append(
                RuleTraceEntry(
                    step="concept_match",
                    rule=f"matched:{concept.concept_label}",
                    delta=result.marks_awarded,
                    running_total=round(raw_score, 2),
                    detail=result.reason,
                )
            )
        elif result.status == "partial":
            matched_concepts.append(result)
            missing_concepts.append(result)
            raw_score += result.marks_awarded
            trace.append(
                RuleTraceEntry(
                    step="concept_partial",
                    rule=f"partial:{concept.concept_label}",
                    delta=result.marks_awarded,
                    running_total=round(raw_score, 2),
                    detail=result.reason,
                )
            )
            if result.is_mandatory:
                mandatory_failed = True
        elif result.status == "ambiguous":
            ambiguous_found = True
            matched_concepts.append(result)
            if result.incorrect_hits:
                incorrect_concepts.append(result)
            raw_score += result.marks_awarded
            flag_reasons.append(f"Ambiguous match for concept '{concept.concept_label}': {result.reason}")
            trace.append(
                RuleTraceEntry(
                    step="concept_ambiguous",
                    rule=f"ambiguous:{concept.concept_label}",
                    delta=result.marks_awarded,
                    running_total=round(raw_score, 2),
                    detail=result.reason,
                )
            )
        elif result.status == "incorrect":
            incorrect_concepts.append(result)
            if result.is_mandatory:
                mandatory_failed = True
            trace.append(
                RuleTraceEntry(
                    step="concept_incorrect",
                    rule=f"incorrect:{concept.concept_label}",
                    delta=0.0,
                    running_total=round(raw_score, 2),
                    detail=result.reason,
                )
            )
        else:  # missing
            missing_concepts.append(result)
            if result.is_mandatory:
                mandatory_failed = True
            trace.append(
                RuleTraceEntry(
                    step="concept_missing",
                    rule=f"missing:{concept.concept_label}",
                    delta=0.0,
                    running_total=round(raw_score, 2),
                    detail=result.reason,
                )
            )

        # Accumulate deterministic rubric deductions
        deduction = result.missing_deduction_applied + result.incorrect_deduction_applied
        if deduction > 0:
            total_deductions += deduction

    # 5. Optional exact concept ordering rule
    if rules.require_exact_order:
        positions = [
            c.first_match_position
            for c in matched_concepts
            if c.first_match_position is not None
        ]
        if positions != sorted(positions):
            flag_reasons.append("Concepts appeared out of required textbook sequence.")
            trace.append(
                RuleTraceEntry(
                    step="order_check",
                    rule="require_exact_order_violation",
                    delta=0.0,
                    running_total=round(raw_score, 2),
                    detail=f"Matched concept positions {positions} are not strictly ascending.",
                )
            )

    # 6. Apply capped deductions & deterministic bounds
    effective_deductions = total_deductions
    if rules.max_negative_deduction > 0:
        effective_deductions = min(total_deductions, rules.max_negative_deduction)

    final_score = raw_score - effective_deductions
    if effective_deductions > 0:
        trace.append(
            RuleTraceEntry(
                step="deductions",
                rule="apply_rubric_deductions",
                delta=-round(effective_deductions, 2),
                running_total=round(final_score, 2),
                detail=f"Applied {effective_deductions:.2f} total mark deduction(s) from missing/incorrect concepts.",
            )
        )

    # Clamp between floor and max_marks
    clamped_score = max(rules.minimum_score_floor, min(rubric.max_marks, final_score))
    clamped_score = round(clamped_score, 2)
    if clamped_score != round(final_score, 2):
        trace.append(
            RuleTraceEntry(
                step="bounds_clamp",
                rule="clamp_to_min_max",
                delta=round(clamped_score - final_score, 2),
                running_total=clamped_score,
                detail=f"Score clamped to [{rules.minimum_score_floor:.2f}, {rubric.max_marks:.2f}].",
            )
        )

    if mandatory_failed:
        flag_reasons.append("One or more mandatory textbook concept(s) were missing, partial, or incorrect.")

    # 7. Determine highlight color and status deterministically
    ratio = clamped_score / rubric.max_marks if rubric.max_marks > 0 else 0.0
    flagged = bool(
        (ocr_confidence is not None and ocr_confidence < rules.min_ocr_confidence_threshold)
        or bool(low_confidence_words)
        or ambiguous_found
        or (word_count < rules.min_word_count and clamped_score < rubric.max_marks)
    )

    if flagged:
        status: AnswerStatus = "uncertain"
        highlight_color: HighlightColor = "yellow"
    elif ratio >= 0.999 and not mandatory_failed and not incorrect_concepts:
        status = "correct"
        highlight_color = "green"
    elif ratio >= 0.70 and not incorrect_concepts:
        status = "correct" if ratio >= 0.85 else "partial"
        highlight_color = "green" if ratio >= 0.85 else "yellow"
    elif ratio > 0:
        status = "partial"
        highlight_color = "yellow"
    else:
        status = "incorrect"
        highlight_color = "red"

    return QuestionEvaluationResult(
        question_id=rubric.question_id,
        question_number=rubric.question_number,
        question_text=rubric.question_text,
        extracted_answer=clean_answer,
        ocr_confidence=ocr_confidence,
        marks_awarded=clamped_score,
        max_marks=rubric.max_marks,
        deductions_total=round(effective_deductions, 2),
        status=status,
        highlight_color=highlight_color,
        matched_concepts=matched_concepts,
        missing_concepts=missing_concepts,
        incorrect_concepts=incorrect_concepts,
        rule_trace=trace,
        flagged_for_review=flagged,
        flag_reasons=flag_reasons,
        textbook_reference_answer=rubric.reference_answer,
        chapter_reference=rubric.chapter_reference,
        textbook_page_reference=rubric.textbook_page_reference,
        engine_version=ENGINE_VERSION,
    )


def evaluate_answer_sheet(
    rubrics: list[QuestionRubric],
    full_ocr_text: str,
    ocr_words: Optional[list[OCRWord]] = None,
    average_ocr_confidence: Optional[float] = None,
) -> ExamEvaluationReport:
    """Segment an entire OCR answer sheet and deterministically evaluate all exam questions."""
    default_conf_threshold = (
        min(r.marking_rules.min_ocr_confidence_threshold for r in rubrics)
        if rubrics
        else 0.65
    )

    segments = segment_answers(
        ocr_text=full_ocr_text,
        ocr_words=ocr_words,
        low_confidence_threshold=default_conf_threshold,
        default_confidence=average_ocr_confidence,
    )

    segment_map: dict[str, SegmentedAnswer] = {
        normalize_question_number(seg.question_number): seg for seg in segments
    }
    matched_seg_keys: set[str] = set()
    question_results: list[QuestionEvaluationResult] = []

    for rubric in rubrics:
        norm_q = normalize_question_number(rubric.question_number)
        seg = segment_map.get(norm_q)
        if seg:
            matched_seg_keys.add(norm_q)
            q_result = evaluate_question_answer(
                rubric=rubric,
                student_answer=seg.raw_text,
                ocr_confidence=seg.ocr_confidence,
                low_confidence_words=seg.low_confidence_words,
            )
        else:
            q_result = evaluate_question_answer(
                rubric=rubric,
                student_answer="",
                ocr_confidence=average_ocr_confidence,
                low_confidence_words=None,
            )
        question_results.append(q_result)

    unmatched_segments = [
        seg for key, seg in segment_map.items() if key not in matched_seg_keys
    ]

    total_awarded = round(sum(r.marks_awarded for r in question_results), 2)
    total_max = round(sum(r.max_marks for r in question_results), 2)
    percentage = round((total_awarded / total_max) * 100.0, 2) if total_max > 0 else 0.0
    has_flagged = any(r.flagged_for_review for r in question_results)

    return ExamEvaluationReport(
        total_marks_awarded=total_awarded,
        total_max_marks=total_max,
        percentage=percentage,
        has_flagged_answers=has_flagged,
        question_results=question_results,
        unmatched_segments=unmatched_segments,
        engine_version=ENGINE_VERSION,
    )
