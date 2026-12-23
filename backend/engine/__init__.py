"""Independent textbook-based deterministic evaluation engine package."""

from .evaluator import evaluate_answer_sheet, evaluate_question_answer
from .models import (
    ConceptMatchResult,
    ConceptRule,
    ENGINE_VERSION,
    ExamEvaluationReport,
    MarkingRules,
    OCRWord,
    QuestionEvaluationResult,
    QuestionRubric,
    SegmentedAnswer,
)
from .segmenter import segment_answers

__all__ = [
    "ENGINE_VERSION",
    "ConceptMatchResult",
    "ConceptRule",
    "ExamEvaluationReport",
    "MarkingRules",
    "OCRWord",
    "QuestionEvaluationResult",
    "QuestionRubric",
    "SegmentedAnswer",
    "evaluate_answer_sheet",
    "evaluate_question_answer",
    "segment_answers",
]
