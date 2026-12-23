"""Deterministic text normalization, tokenization, stemming, and fuzzy matching utilities."""

from __future__ import annotations

import re
from difflib import SequenceMatcher

NEGATION_WORDS = frozenset({
    "no", "not", "never", "neither", "nor", "none", "nothing", "nowhere",
    "without", "hardly", "barely", "scarcely", "lack", "lacks", "lacking",
    "dont", "doesnt", "didnt", "isnt", "arent", "wasnt", "werent",
    "cant", "cannot", "couldnt", "shouldnt", "wouldnt", "wont", "hasnt",
    "havent", "hadnt", "false", "incorrect", "wrong", "absent", "unable",
})

STOPWORDS = frozenset({
    "a", "an", "the", "is", "am", "are", "was", "were", "be", "been", "being",
    "of", "in", "to", "for", "with", "on", "at", "by", "from", "as", "into",
    "that", "this", "these", "those", "it", "its", "they", "them", "their",
    "we", "our", "you", "your", "he", "she", "him", "her", "which", "who",
    "whom", "whose", "where", "when", "why", "how", "and", "or", "but", "if",
    "then", "than", "so", "such", "very", "also", "just", "only", "can", "may",
    "might", "will", "would", "shall", "should", "do", "does", "did", "has",
    "have", "had",
})

# Common English derivational suffixes ordered longest first
_SUFFIXES = (
    "ization", "ational", "fulness", "ousness", "iveness", "ication",
    "ation", "ition", "ement", "ment", "ness", "able", "ible", "ance",
    "ence", "ship", "tion", "sion", "ally", "ical", "ized", "izing",
    "ates", "ated", "ating", "ers", "ors", "ies", "ied", "ing", "ity",
    "ive", "ous", "ful", "less", "ant", "ent", "ism", "ist", "ize",
    "ed", "es", "ly", "er", "or", "s",
)


def normalize_whitespace(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def normalize_text(text: str, case_sensitive: bool = False) -> str:
    """Clean OCR punctuation noise while keeping apostrophes inside contractions stripped cleanly."""
    cleaned = text or ""
    # Replace common OCR smart quotes/dashes
    cleaned = (
        cleaned.replace("\u2019", "'")
        .replace("\u2018", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u2013", " ")
        .replace("\u2014", " ")
        .replace("-", " ")
    )
    if not case_sensitive:
        cleaned = cleaned.lower()
    # Remove apostrophes inside words so "doesn't" -> "doesnt"
    cleaned = re.sub(r"(?<=\w)'(?=\w)", "", cleaned)
    # Replace remaining punctuation with spaces (keep digits, letters, basic math symbols like %, +)
    cleaned = re.sub(r"[^\w\s%+]", " ", cleaned)
    return normalize_whitespace(cleaned)


def tokenize(text: str, case_sensitive: bool = False) -> list[str]:
    norm = normalize_text(text, case_sensitive=case_sensitive)
    if not norm:
        return []
    return norm.split(" ")


def simple_stem(word: str) -> str:
    """Deterministic lightweight suffix stripper (no external NLTK/corpus downloads needed)."""
    w = word.lower()
    if len(w) <= 3 or w.isdigit():
        return w
    # Special endings
    if w.endswith("ies") and len(w) > 4:
        return w[:-3] + "y"
    if w.endswith("ves") and len(w) > 4:
        return w[:-3] + "f"
    for suffix in _SUFFIXES:
        if w.endswith(suffix) and len(w) - len(suffix) >= 3:
            stem = w[: -len(suffix)]
            # Collapse doubled final consonant like "running" -> "run"
            if len(stem) >= 3 and stem[-1] == stem[-2] and stem[-1] not in "lsz":
                stem = stem[:-1]
            return stem
    return w


def fuzzy_ratio(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return SequenceMatcher(None, a, b).ratio()


def is_negated_at(tokens: list[str], start_idx: int, window: int = 3) -> bool:
    """Check deterministically whether a negation token precedes start_idx within `window` tokens."""
    left = max(0, start_idx - window)
    for i in range(left, start_idx):
        if tokens[i].lower() in NEGATION_WORDS:
            return True
    return False


def count_content_words(text: str) -> int:
    return sum(1 for tok in tokenize(text) if tok not in STOPWORDS and len(tok) > 1)


def normalize_question_number(raw: str) -> str:
    """Normalize labels like 'Q. 1(a)', 'Ans 1a', '1 (a)' -> '1a'."""
    s = (raw or "").strip().lower()
    s = re.sub(r"^(question|ques|ans|answer|q)\s*\.?\s*", "", s)
    s = re.sub(r"[\s\.\)\(:]+", "", s)
    return s
