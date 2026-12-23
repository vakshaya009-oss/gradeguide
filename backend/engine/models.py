"""Pure data models for the deterministic textbook-based evaluation engine.

ZERO LLM dependencies exist in this module or anywhere inside backend/engine.
"""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

ENGINE_VERSION = "1.0.0-deterministic"

AnswerStatus = Literal["correct", "partial", "incorrect", "uncertain"]
HighlightColor = Literal["green", "red", "yellow"]
MatchMode = Literal["any", "all", "threshold"]


class MarkingRules(BaseModel):
    fuzzy_threshold: float = Field(default=0.84, ge=0.5, le=1.0)
    min_ocr_confidence_threshold: float = Field(default=0.65, ge=0.0, le=1.0)
    require_exact_order: bool = False
    allow_partial_marks: bool = True
    case_sensitive: bool = False
    max_negative_deduction: float = Field(default=0.0, ge=0.0)
    minimum_score_floor: float = Field(default=0.0, ge=0.0)
    partial_match_ratio: float = Field(default=0.5, ge=0.0, le=1.0)
    min_word_count: int = Field(default=3, ge=0)
    ambiguity_margin: float = Field(default=0.15, ge=0.0, le=0.5)


class ConceptRule(BaseModel):
    id: str
    concept_label: str
    description: str = ""
    expected_keywords: list[str] = Field(default_factory=list)
    accepted_synonyms: dict[str, list[str]] = Field(default_factory=dict)
    incorrect_indicators: list[str] = Field(default_factory=list)
    marks_allocated: float = Field(ge=0.0)
    missing_deduction: float = Field(default=0.0, ge=0.0)
    incorrect_deduction: float = Field(default=0.0, ge=0.0)
    is_mandatory: bool = False
    match_mode: MatchMode = "any"
    min_keyword_matches: int = Field(default=1, ge=1)
    order_index: int = 0


class QuestionRubric(BaseModel):
    question_id: str
    question_number: str
    question_text: str
    reference_answer: str
    textbook_excerpt: Optional[str] = None
    chapter_reference: Optional[str] = None
    textbook_page_reference: Optional[str] = None
    max_marks: float = Field(gt=0.0)
    marking_rules: MarkingRules = Field(default_factory=MarkingRules)
    concepts: list[ConceptRule] = Field(default_factory=list)
    is_verified: bool = True


class OCRWord(BaseModel):
    text: str
    confidence: float = Field(ge=0.0, le=1.0)
    page: int = 1
    line_num: int = 0


class SegmentedAnswer(BaseModel):
    question_number: str
    raw_text: str
    ocr_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    low_confidence_words: list[str] = Field(default_factory=list)


class KeywordMatchDetail(BaseModel):
    expected_term: str
    matched_text: str
    match_type: Literal["exact", "synonym", "stem", "fuzzy"]
    similarity: float
    position: int
    negated: bool = False


class ConceptMatchResult(BaseModel):
    concept_id: str
    concept_label: str
    marks_allocated: float
    marks_awarded: float
    missing_deduction_applied: float = 0.0
    incorrect_deduction_applied: float = 0.0
    status: Literal["matched", "partial", "missing", "incorrect", "ambiguous"]
    matched_keywords: list[KeywordMatchDetail] = Field(default_factory=list)
    missing_keywords: list[str] = Field(default_factory=list)
    incorrect_hits: list[str] = Field(default_factory=list)
    first_match_position: Optional[int] = None
    is_mandatory: bool = False
    reason: str = ""


class RuleTraceEntry(BaseModel):
    step: str
    rule: str
    delta: float = 0.0
    running_total: float = 0.0
    detail: str


class QuestionEvaluationResult(BaseModel):
    question_id: str
    question_number: str
    question_text: str
    extracted_answer: str
    ocr_confidence: Optional[float] = None
    marks_awarded: float
    max_marks: float
    deductions_total: float
    status: AnswerStatus
    highlight_color: HighlightColor
    matched_concepts: list[ConceptMatchResult] = Field(default_factory=list)
    missing_concepts: list[ConceptMatchResult] = Field(default_factory=list)
    incorrect_concepts: list[ConceptMatchResult] = Field(default_factory=list)
    rule_trace: list[RuleTraceEntry] = Field(default_factory=list)
    flagged_for_review: bool = False
    flag_reasons: list[str] = Field(default_factory=list)
    textbook_reference_answer: str
    chapter_reference: Optional[str] = None
    textbook_page_reference: Optional[str] = None
    engine_version: str = ENGINE_VERSION


class ExamEvaluationReport(BaseModel):
    total_marks_awarded: float
    total_max_marks: float
    percentage: float
    has_flagged_answers: bool
    question_results: list[QuestionEvaluationResult]
    unmatched_segments: list[SegmentedAnswer] = Field(default_factory=list)
    engine_version: str = ENGINE_VERSION
