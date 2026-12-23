"""Unit tests for the Chapter-Wise Smart MCQ Quiz validation, deduplication & scoring."""

from services.quiz_service import (
    _extract_json_array,
    score_quiz_submission,
    validate_and_dedupe_mcqs,
)


def test_validate_and_dedupe_filters_invalid_and_duplicates():
    raw = [
        {
            "question": "What is supervised learning in machine learning?",
            "options": ["Labeled data", "Unlabeled data", "Random walk", "Sorting"],
            "correct_option_index": 0,
            "explanation": "Supervised learning trains on labeled input-output pairs.",
        },
        # Duplicate (case & punctuation ignored)
        {
            "question": "What is supervised learning in machine learning",
            "options": ["A", "B", "C", "D"],
            "correct_option_index": 1,
            "explanation": "Duplicate question.",
        },
        # Invalid: only 3 options
        {
            "question": "Invalid three option question?",
            "options": ["One", "Two", "Three"],
            "correct_option_index": 0,
            "explanation": "Missing fourth option.",
        },
        # Invalid: out-of-range index
        {
            "question": "Invalid answer index question?",
            "options": ["One", "Two", "Three", "Four"],
            "correct_option_index": 4,
            "explanation": "Index must be 0..3.",
        },
    ]

    result = validate_and_dedupe_mcqs(raw)
    assert len(result) == 1
    assert result[0]["correct_option_index"] == 0


def test_extract_json_array_handles_markdown_fences_and_garbage():
    fenced = '```json\n[{"question": "Test question here?"}]\n```'
    assert isinstance(_extract_json_array(fenced), list)
    assert _extract_json_array("not valid json at all") == []


def test_score_quiz_submission_handles_correct_incorrect_and_unanswered():
    questions = [
        {
            "id": "q1",
            "question": "Question 1?",
            "options": ["A", "B", "C", "D"],
            "correct_option_index": 1,
            "explanation": "B is correct.",
        },
        {
            "id": "q2",
            "question": "Question 2?",
            "options": ["A", "B", "C", "D"],
            "correct_option_index": 2,
            "explanation": "C is correct.",
        },
        {
            "id": "q3",
            "question": "Question 3?",
            "options": ["A", "B", "C", "D"],
            "correct_option_index": 0,
            "explanation": "A is correct.",
        },
    ]
    responses = {"q1": 1, "q2": 0}  # q3 unanswered
    result = score_quiz_submission(questions, responses)

    assert result["total_questions"] == 3
    assert result["correct_count"] == 1
    assert result["incorrect_count"] == 1
    assert result["unanswered_count"] == 1
    assert result["score"] == 1
    assert result["percentage"] == 33.33
    assert result["breakdown"][0]["status"] == "correct"
    assert result["breakdown"][1]["status"] == "incorrect"
    assert result["breakdown"][2]["status"] == "unanswered"
