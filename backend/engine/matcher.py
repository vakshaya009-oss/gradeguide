"""Deterministic concept, keyword, synonym, negation, and misconception matching."""

from __future__ import annotations

from typing import Optional

from .models import ConceptMatchResult, ConceptRule, KeywordMatchDetail, MarkingRules
from .normalizer import (
    fuzzy_ratio,
    is_negated_at,
    normalize_text,
    simple_stem,
    tokenize,
)


def _find_term_in_tokens(
    term: str,
    answer_tokens: list[str],
    answer_stems: list[str],
    case_sensitive: bool,
    fuzzy_threshold: float,
    match_type_label: str,
) -> Optional[KeywordMatchDetail]:
    """Search for a single-word or multi-word term deterministically inside answer tokens."""
    term_tokens = tokenize(term, case_sensitive=case_sensitive)
    if not term_tokens:
        return None

    t_len = len(term_tokens)
    a_len = len(answer_tokens)
    if t_len > a_len:
        return None

    term_stems = [simple_stem(t) for t in term_tokens]
    best_fuzzy: Optional[KeywordMatchDetail] = None

    for i in range(a_len - t_len + 1):
        window_tokens = answer_tokens[i : i + t_len]
        window_stems = answer_stems[i : i + t_len]
        window_text = " ".join(window_tokens)
        term_text = " ".join(term_tokens)

        negated = is_negated_at(answer_tokens, i)

        # 1. Exact token match
        if window_tokens == term_tokens:
            return KeywordMatchDetail(
                expected_term=term,
                matched_text=window_text,
                match_type="synonym" if match_type_label == "synonym" else "exact",
                similarity=1.0,
                position=i,
                negated=negated,
            )

        # 2. Stem match (e.g. "absorbs" == "absorbing", "plants" == "plant")
        if window_stems == term_stems:
            return KeywordMatchDetail(
                expected_term=term,
                matched_text=window_text,
                match_type="synonym" if match_type_label == "synonym" else "stem",
                similarity=0.96,
                position=i,
                negated=negated,
            )

        # 3. Fuzzy match (for minor OCR typos, e.g. "chlorophyl" -> "chlorophyll")
        if len(term_text) >= 4:
            sim = fuzzy_ratio(term_text, window_text)
            if sim >= fuzzy_threshold:
                if best_fuzzy is None or sim > best_fuzzy.similarity:
                    best_fuzzy = KeywordMatchDetail(
                        expected_term=term,
                        matched_text=window_text,
                        match_type="synonym" if match_type_label == "synonym" else "fuzzy",
                        similarity=round(sim, 4),
                        position=i,
                        negated=negated,
                    )

    return best_fuzzy


def _detect_incorrect_indicators(
    indicators: list[str],
    answer_text_norm: str,
    answer_tokens: list[str],
    answer_stems: list[str],
    rules: MarkingRules,
) -> list[str]:
    hits: list[str] = []
    for phrase in indicators:
        phrase_norm = normalize_text(phrase, case_sensitive=rules.case_sensitive)
        if not phrase_norm:
            continue
        if phrase_norm in answer_text_norm:
            hits.append(phrase)
            continue
        found = _find_term_in_tokens(
            term=phrase,
            answer_tokens=answer_tokens,
            answer_stems=answer_stems,
            case_sensitive=rules.case_sensitive,
            fuzzy_threshold=max(0.88, rules.fuzzy_threshold),
            match_type_label="exact",
        )
        if found and not found.negated:
            hits.append(phrase)
    return hits


def match_concept(
    concept: ConceptRule,
    answer_text: str,
    rules: MarkingRules,
) -> ConceptMatchResult:
    """Evaluate a single rubric concept against the student's extracted answer text."""
    norm_answer = normalize_text(answer_text, case_sensitive=rules.case_sensitive)
    answer_tokens = tokenize(answer_text, case_sensitive=rules.case_sensitive)
    answer_stems = [simple_stem(t) for t in answer_tokens]

    # Step 1: Check explicit misconception / incorrect indicator phrases
    incorrect_hits = _detect_incorrect_indicators(
        concept.incorrect_indicators,
        norm_answer,
        answer_tokens,
        answer_stems,
        rules,
    )

    matched_details: list[KeywordMatchDetail] = []
    negated_hits: list[KeywordMatchDetail] = []
    missing_keywords: list[str] = []

    # Step 2: Check each expected keyword and its accepted synonyms
    for keyword in concept.expected_keywords:
        match = _find_term_in_tokens(
            term=keyword,
            answer_tokens=answer_tokens,
            answer_stems=answer_stems,
            case_sensitive=rules.case_sensitive,
            fuzzy_threshold=rules.fuzzy_threshold,
            match_type_label="exact",
        )

        # Try accepted synonyms if keyword not directly matched
        if match is None:
            syns = concept.accepted_synonyms.get(keyword, [])
            if not syns:
                # Case-insensitive lookup fallback
                for syn_key, syn_vals in concept.accepted_synonyms.items():
                    if syn_key.lower() == keyword.lower():
                        syns = syn_vals
                        break
            for syn in syns:
                syn_match = _find_term_in_tokens(
                    term=syn,
                    answer_tokens=answer_tokens,
                    answer_stems=answer_stems,
                    case_sensitive=rules.case_sensitive,
                    fuzzy_threshold=rules.fuzzy_threshold,
                    match_type_label="synonym",
                )
                if syn_match is not None:
                    syn_match.expected_term = f"{keyword} (synonym: {syn})"
                    match = syn_match
                    break

        if match is not None:
            if match.negated:
                negated_hits.append(match)
                missing_keywords.append(keyword)
            else:
                matched_details.append(match)
        else:
            missing_keywords.append(keyword)

    # Also allow standalone synonyms keyed by concept-level key not in expected_keywords
    if not concept.expected_keywords and concept.accepted_synonyms:
        for base_term, syns in concept.accepted_synonyms.items():
            for syn in [base_term, *syns]:
                syn_match = _find_term_in_tokens(
                    term=syn,
                    answer_tokens=answer_tokens,
                    answer_stems=answer_stems,
                    case_sensitive=rules.case_sensitive,
                    fuzzy_threshold=rules.fuzzy_threshold,
                    match_type_label="synonym" if syn != base_term else "exact",
                )
                if syn_match is not None and not syn_match.negated:
                    matched_details.append(syn_match)
                    break

    total_expected = len(concept.expected_keywords)
    num_matched = len(matched_details)
    first_pos = min((m.position for m in matched_details), default=None)

    # Step 3: Determine required match satisfaction based on match_mode
    if concept.match_mode == "all":
        required_count = total_expected if total_expected > 0 else 1
    elif concept.match_mode == "threshold":
        required_count = min(concept.min_keyword_matches, max(total_expected, 1))
    else:  # 'any'
        required_count = 1

    # Step 4: Determine concept status and deterministic marks
    has_incorrect = bool(incorrect_hits) or (bool(negated_hits) and num_matched == 0)
    has_borderline_fuzzy = any(
        m.match_type == "fuzzy" and (m.similarity - rules.fuzzy_threshold) < rules.ambiguity_margin
        for m in matched_details
    )

    if has_incorrect and num_matched == 0:
        reason_parts = []
        if incorrect_hits:
            reason_parts.append(f"Incorrect concept phrase(s) detected: {', '.join(incorrect_hits)}")
        if negated_hits:
            reason_parts.append(
                f"Negated expected keyword(s): {', '.join(h.expected_term for h in negated_hits)}"
            )
        return ConceptMatchResult(
            concept_id=concept.id,
            concept_label=concept.concept_label,
            marks_allocated=concept.marks_allocated,
            marks_awarded=0.0,
            missing_deduction_applied=0.0,
            incorrect_deduction_applied=concept.incorrect_deduction,
            status="incorrect",
            matched_keywords=[],
            missing_keywords=missing_keywords,
            incorrect_hits=[*incorrect_hits, *(f"NOT {h.matched_text}" for h in negated_hits)],
            first_match_position=None,
            is_mandatory=concept.is_mandatory,
            reason="; ".join(reason_parts),
        )

    if has_incorrect and num_matched > 0:
        # Conflicting signal: student wrote both a matching keyword and an incorrect phrase -> flag ambiguous
        awarded = round(concept.marks_allocated * rules.partial_match_ratio, 2) if rules.allow_partial_marks else 0.0
        return ConceptMatchResult(
            concept_id=concept.id,
            concept_label=concept.concept_label,
            marks_allocated=concept.marks_allocated,
            marks_awarded=awarded,
            incorrect_deduction_applied=concept.incorrect_deduction,
            status="ambiguous",
            matched_keywords=matched_details,
            missing_keywords=missing_keywords,
            incorrect_hits=[*incorrect_hits, *(f"NOT {h.matched_text}" for h in negated_hits)],
            first_match_position=first_pos,
            is_mandatory=concept.is_mandatory,
            reason="Both expected concept keyword(s) and incorrect/conflicting statement detected; flagged for manual review.",
        )

    if num_matched >= required_count:
        status = "ambiguous" if has_borderline_fuzzy else "matched"
        reason = (
            f"Matched {num_matched}/{max(total_expected, 1)} expected keyword(s) via "
            + ", ".join(f"'{m.matched_text}' ({m.match_type}, {m.similarity:.2f})" for m in matched_details)
        )
        if has_borderline_fuzzy:
            reason += " [borderline fuzzy match — review recommended]"
        return ConceptMatchResult(
            concept_id=concept.id,
            concept_label=concept.concept_label,
            marks_allocated=concept.marks_allocated,
            marks_awarded=round(concept.marks_allocated, 2),
            status=status,
            matched_keywords=matched_details,
            missing_keywords=missing_keywords,
            first_match_position=first_pos,
            is_mandatory=concept.is_mandatory,
            reason=reason,
        )

    if num_matched > 0 and rules.allow_partial_marks:
        ratio = num_matched / max(required_count, 1)
        effective_ratio = min(ratio, rules.partial_match_ratio if required_count == total_expected else ratio)
        partial_marks = round(concept.marks_allocated * effective_ratio, 2)
        return ConceptMatchResult(
            concept_id=concept.id,
            concept_label=concept.concept_label,
            marks_allocated=concept.marks_allocated,
            marks_awarded=partial_marks,
            missing_deduction_applied=0.0,
            status="partial",
            matched_keywords=matched_details,
            missing_keywords=missing_keywords,
            first_match_position=first_pos,
            is_mandatory=concept.is_mandatory,
            reason=(
                f"Partial match: {num_matched}/{required_count} required keyword(s) found; "
                f"awarded {partial_marks}/{concept.marks_allocated} marks."
            ),
        )

    return ConceptMatchResult(
        concept_id=concept.id,
        concept_label=concept.concept_label,
        marks_allocated=concept.marks_allocated,
        marks_awarded=0.0,
        missing_deduction_applied=concept.missing_deduction,
        status="missing",
        matched_keywords=[],
        missing_keywords=missing_keywords,
        first_match_position=None,
        is_mandatory=concept.is_mandatory,
        reason=f"Concept missing (expected keywords: {', '.join(concept.expected_keywords) or concept.concept_label}).",
    )
