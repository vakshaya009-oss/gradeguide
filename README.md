# RubricCore — Independent Textbook-Based Rule-Driven Answer Evaluation Engine

A complete full-stack web application that evaluates handwritten student answer sheets strictly using **deterministic Python textbook rules** — never an LLM.

> **Zero-LLM Grading Guarantee:** Examination marks, partial credit, deductions, and manual review flags are computed exclusively inside [`backend/engine/`](backend/engine/) using deterministic matching, synonyms, negation checks, and rubric rules. Gemini API is strictly isolated inside [`backend/services/doubt_chatbot.py`](backend/services/doubt_chatbot.py) for an optional student academic doubt-solving chatbot only.

---

## Project Structure

```
textbook-eval-engine/
├── supabase/
│   └── schema.sql                 # Full Postgres schema, triggers, RLS policies & storage buckets
├── backend/
│   ├── engine/                    # Standalone deterministic rule engine (ZERO LLM imports)
│   │   ├── models.py
│   │   ├── normalizer.py          # Normalization, lightweight stemming, fuzzy matching, negation
│   │   ├── segmenter.py           # Question number & answer segmentation from OCR text
│   │   ├── matcher.py             # Concept, keyword, synonym & misconception matching
│   │   └── evaluator.py           # Deterministic scoring, partial credit, deductions & rule trace
│   ├── services/
│   │   ├── pdf_extractor.py       # Textbook PDF extraction (pdfplumber + pypdf)
│   │   ├── ocr_service.py         # Handwritten OCR (Tesseract + Pillow preprocessing + confidence)
│   │   ├── supabase_client.py     # Supabase Admin client & JWT verification
│   │   └── doubt_chatbot.py       # OPTIONAL Gemini doubt-solver (strictly isolated)
│   ├── tests/
│   │   ├── sample_questions.json
│   │   └── test_evaluator.py
│   ├── run_engine_tests.py        # CLI runner for testing sample questions standalone
│   ├── main.py                    # FastAPI server
│   ├── config.py
│   ├── requirements.txt
│   └── .env.example
└── frontend/                      # React + TypeScript + Tailwind CSS + Vite + Recharts
    ├── .env.example
    └── src/
```

---

## 1. Set Up Supabase

1. Create a Supabase project.
2. Open the **SQL Editor** and execute [`supabase/schema.sql`](supabase/schema.sql).
   - Creates tables: `profiles`, `subjects`, `chapters`, `topics`, `textbooks`, `textbook_pages`, `examinations`, `exam_questions`, `rubric_concepts`, `submissions`, `submission_pages`, `evaluation_results`, `doubt_chat_messages`.
   - Configures Row Level Security (RLS) policies for `student` and `admin` roles.
   - Creates private Storage buckets: `textbooks` and `answer-sheets`.
3. Copy your Project URL, `anon` key, and `service_role` key from **Project Settings → API**.

---

## 2. Set Up & Test the Python Evaluation Engine (Before Connecting Uploads)

Requires **Python 3.11+** and **Tesseract OCR** (for real handwritten answer extraction).

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Run standalone engine unit tests (no DB or OCR needed)
```powershell
pytest tests/test_evaluator.py -v
python run_engine_tests.py
```

### Configure Backend Environment
```powershell
Copy-Item .env.example .env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
# Optional: set TESSERACT_CMD=C:\Program Files\Tesseract-OCR\tesseract.exe
# Optional: set GEMINI_API_KEY for the student doubt-solving chatbot only
```

### Start the FastAPI Backend
```powershell
uvicorn main:app --reload --port 8000
```

---

## 3. Set Up & Run the React Frontend

```powershell
cd frontend
Copy-Item .env.example .env
# Fill in VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_API_BASE_URL=http://localhost:8000

npm install
npm run dev
```

Open `http://localhost:5173`.

---

## Core Modules Included

- **Admin Module** (`/admin/*`)
  - Upload textbook PDFs to Supabase Storage & organize by Subject → Chapter → Topic.
  - Extract page-indexed textbook content via Python backend and preview extracted text.
  - Create & publish Examinations.
  - Configure reference answers, chapter/page links, expected keywords, accepted synonyms, incorrect indicator phrases, marks allocated per concept, missing/incorrect deductions, fuzzy & OCR thresholds, and rubric verification status.
  - Built-in **Dry-Run Engine Tester** inside Reference Answers & Rubrics.
  - **Manual Review Queue** for yellow-flagged unclear handwriting or ambiguous matches.
- **Student Module** (`/submit`, `/profile`, `/history`)
  - Supabase Auth login/signup & editable student profile.
  - Live browser camera capture (`getUserMedia`), multi-page capture, preview, retake, reorder, delete, plus gallery image & PDF uploads.
  - Real Supabase Storage upload and Python OCR + deterministic evaluation pipeline.
- **Result Page** (`/results/:submissionId`)
  - Green (correct), Yellow (uncertain/partial/flagged), Red (incorrect/missing) highlighting.
  - Student OCR answer, textbook-based correct reference answer, matched/missing/incorrect concepts, deductions, marks awarded/max, total score & percentage, chapter & page references, and expandable deterministic rule audit trace.
- **Dashboard** (`/`)
  - Student profile summary, overall academic percentage, subject-wise bar chart with 70% threshold, subjects scoring below 70% alert panel, improvement tracking line chart, and evaluation history table.
- **Optional Academic Doubt-Solving Chatbot**
  - Floating drawer calling `/api/chat` (Gemini API). Disabled safely when `GEMINI_API_KEY` is not set. Never used for grading.
- **No Fake Data & No Quizzes**
  - Displays honest empty/setup states until connected to a live Supabase project.
  - Quizzes are intentionally excluded as requested.
