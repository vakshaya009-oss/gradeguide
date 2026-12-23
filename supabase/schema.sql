-- ============================================================================
-- Independent Textbook-Based Rule-Driven Answer Evaluation Engine
-- Complete Supabase PostgreSQL Schema, RLS Policies & Storage Buckets
-- Run this script in your Supabase SQL Editor.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- ENUMS
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('student', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.extraction_status as enum ('pending', 'processing', 'completed', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.submission_status as enum (
    'uploaded',
    'ocr_processing',
    'evaluating',
    'evaluated',
    'needs_review',
    'reviewed',
    'failed'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.answer_status as enum ('correct', 'incorrect', 'uncertain', 'partial');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.highlight_color as enum ('green', 'red', 'yellow');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- HELPER FUNCTIONS
-- ----------------------------------------------------------------------------
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- PROFILES (extends auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  role public.user_role not null default 'student',
  student_id_code text,
  grade_level text,
  institution text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- Auto-create profile row when a new user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    case
      when coalesce(new.raw_user_meta_data ->> 'role', 'student') = 'admin' then 'admin'::public.user_role
      else 'student'::public.user_role
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- SUBJECTS, CHAPTERS, TOPICS
-- ----------------------------------------------------------------------------
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  code text,
  description text,
  grade_level text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_subjects_updated_at on public.subjects;
create trigger trg_subjects_updated_at
  before update on public.subjects
  for each row execute function public.handle_updated_at();

create table if not exists public.chapters (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  chapter_number integer not null,
  title text not null,
  description text,
  start_page integer,
  end_page integer,
  created_at timestamptz not null default now(),
  unique(subject_id, chapter_number)
);

create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  title text not null,
  summary text,
  page_start integer,
  page_end integer,
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- TEXTBOOKS & EXTRACTED PAGES
-- ----------------------------------------------------------------------------
create table if not exists public.textbooks (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  chapter_id uuid references public.chapters(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  title text not null,
  edition text,
  author text,
  storage_path text not null,
  file_name text not null,
  file_size_bytes bigint,
  total_pages integer,
  extraction_status public.extraction_status not null default 'pending',
  extraction_error text,
  extracted_at timestamptz,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_textbooks_updated_at on public.textbooks;
create trigger trg_textbooks_updated_at
  before update on public.textbooks
  for each row execute function public.handle_updated_at();

create table if not exists public.textbook_pages (
  id uuid primary key default gen_random_uuid(),
  textbook_id uuid not null references public.textbooks(id) on delete cascade,
  chapter_id uuid references public.chapters(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  page_number integer not null,
  content text not null default '',
  detected_heading text,
  word_count integer not null default 0,
  created_at timestamptz not null default now(),
  unique(textbook_id, page_number)
);

create index if not exists idx_textbook_pages_textbook on public.textbook_pages(textbook_id, page_number);
create index if not exists idx_textbook_pages_fts on public.textbook_pages using gin (to_tsvector('english', content));

-- ----------------------------------------------------------------------------
-- EXAMINATIONS
-- ----------------------------------------------------------------------------
create table if not exists public.examinations (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  title text not null,
  exam_code text,
  description text,
  exam_date date,
  total_marks numeric(8,2) not null default 0,
  passing_percentage numeric(5,2) not null default 40.00,
  is_published boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_examinations_updated_at on public.examinations;
create trigger trg_examinations_updated_at
  before update on public.examinations
  for each row execute function public.handle_updated_at();

-- ----------------------------------------------------------------------------
-- QUESTIONS, REFERENCE ANSWERS & DETERMINISTIC RUBRIC CONCEPTS
-- ----------------------------------------------------------------------------
create table if not exists public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  chapter_id uuid references public.chapters(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  textbook_id uuid references public.textbooks(id) on delete set null,
  question_number text not null,
  question_text text not null,
  reference_answer text not null,
  textbook_excerpt text,
  textbook_page_start integer,
  textbook_page_end integer,
  max_marks numeric(8,2) not null check (max_marks > 0),
  -- Deterministic marking rule settings
  marking_rules jsonb not null default jsonb_build_object(
    'fuzzy_threshold', 0.84,
    'min_ocr_confidence_threshold', 0.65,
    'require_exact_order', false,
    'allow_partial_marks', true,
    'case_sensitive', false,
    'max_negative_deduction', 0.0,
    'minimum_score_floor', 0.0,
    'partial_match_ratio', 0.5,
    'min_word_count', 3,
    'ambiguity_margin', 0.15
  ),
  is_verified boolean not null default false,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(examination_id, question_number)
);

drop trigger if exists trg_exam_questions_updated_at on public.exam_questions;
create trigger trg_exam_questions_updated_at
  before update on public.exam_questions
  for each row execute function public.handle_updated_at();

create table if not exists public.rubric_concepts (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.exam_questions(id) on delete cascade,
  concept_label text not null,
  description text,
  expected_keywords text[] not null default '{}',
  accepted_synonyms jsonb not null default '{}'::jsonb,
  -- e.g. {"photosynthesis": ["light synthesis", "carbon fixation"], "chlorophyll": ["green pigment"]}
  incorrect_indicators text[] not null default '{}',
  -- phrases that indicate a misconception / incorrect concept
  marks_allocated numeric(8,2) not null check (marks_allocated >= 0),
  missing_deduction numeric(8,2) not null default 0 check (missing_deduction >= 0),
  incorrect_deduction numeric(8,2) not null default 0 check (incorrect_deduction >= 0),
  is_mandatory boolean not null default false,
  match_mode text not null default 'any' check (match_mode in ('any', 'all', 'threshold')),
  min_keyword_matches integer not null default 1 check (min_keyword_matches >= 1),
  order_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_rubric_concepts_updated_at on public.rubric_concepts;
create trigger trg_rubric_concepts_updated_at
  before update on public.rubric_concepts
  for each row execute function public.handle_updated_at();

create index if not exists idx_rubric_concepts_question on public.rubric_concepts(question_id, order_index);

-- Keep examinations.total_marks synchronized with exam_questions
create or replace function public.sync_examination_total_marks()
returns trigger
language plpgsql
as $$
declare
  target_exam_id uuid;
begin
  target_exam_id := coalesce(new.examination_id, old.examination_id);
  update public.examinations
  set total_marks = coalesce((
    select sum(max_marks) from public.exam_questions
    where examination_id = target_exam_id
  ), 0)
  where id = target_exam_id;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_exam_marks on public.exam_questions;
create trigger trg_sync_exam_marks
  after insert or update or delete on public.exam_questions
  for each row execute function public.sync_examination_total_marks();

-- ----------------------------------------------------------------------------
-- STUDENT SUBMISSIONS & ANSWER SHEET PAGES
-- ----------------------------------------------------------------------------
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  examination_id uuid not null references public.examinations(id) on delete restrict,
  status public.submission_status not null default 'uploaded',
  combined_ocr_text text,
  average_ocr_confidence numeric(5,4),
  total_marks_awarded numeric(8,2),
  total_max_marks numeric(8,2),
  percentage numeric(6,2),
  has_flagged_answers boolean not null default false,
  evaluation_engine_version text,
  error_message text,
  submitted_at timestamptz not null default now(),
  evaluated_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_submissions_updated_at on public.submissions;
create trigger trg_submissions_updated_at
  before update on public.submissions
  for each row execute function public.handle_updated_at();

create index if not exists idx_submissions_student on public.submissions(student_id, submitted_at desc);
create index if not exists idx_submissions_subject on public.submissions(subject_id, submitted_at desc);

create table if not exists public.submission_pages (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  page_order integer not null,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  source_type text not null default 'upload' check (source_type in ('camera', 'gallery', 'pdf')),
  ocr_text text,
  ocr_confidence numeric(5,4),
  ocr_words_json jsonb,
  created_at timestamptz not null default now(),
  unique(submission_id, page_order)
);

-- ----------------------------------------------------------------------------
-- EVALUATION RESULTS (PER QUESTION - DETERMINISTIC RULE OUTPUT)
-- ----------------------------------------------------------------------------
create table if not exists public.evaluation_results (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  question_id uuid not null references public.exam_questions(id) on delete restrict,
  question_number text not null,
  extracted_answer text not null default '',
  ocr_confidence numeric(5,4),
  marks_awarded numeric(8,2) not null default 0,
  max_marks numeric(8,2) not null,
  deductions_total numeric(8,2) not null default 0,
  status public.answer_status not null,
  highlight_color public.highlight_color not null,
  matched_concepts jsonb not null default '[]'::jsonb,
  missing_concepts jsonb not null default '[]'::jsonb,
  incorrect_concepts jsonb not null default '[]'::jsonb,
  rule_trace jsonb not null default '[]'::jsonb,
  -- audit log of every deterministic rule applied
  flagged_for_review boolean not null default false,
  flag_reasons text[] not null default '{}',
  textbook_reference_answer text not null,
  chapter_reference text,
  textbook_page_reference text,
  manual_override_marks numeric(8,2),
  manual_override_notes text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(submission_id, question_id)
);

drop trigger if exists trg_evaluation_results_updated_at on public.evaluation_results;
create trigger trg_evaluation_results_updated_at
  before update on public.evaluation_results
  for each row execute function public.handle_updated_at();

create index if not exists idx_eval_results_submission on public.evaluation_results(submission_id);
create index if not exists idx_eval_results_flagged on public.evaluation_results(flagged_for_review) where flagged_for_review = true;

-- ----------------------------------------------------------------------------
-- OPTIONAL DOUBT-SOLVING CHAT LOGS (GEMINI - NEVER USED FOR GRADING)
-- ----------------------------------------------------------------------------
create table if not exists public.doubt_chat_messages (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  role text not null check (role in ('user', 'assistant')),
  message text not null,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.chapters enable row level security;
alter table public.topics enable row level security;
alter table public.textbooks enable row level security;
alter table public.textbook_pages enable row level security;
alter table public.examinations enable row level security;
alter table public.exam_questions enable row level security;
alter table public.rubric_concepts enable row level security;
alter table public.submissions enable row level security;
alter table public.submission_pages enable row level security;
alter table public.evaluation_results enable row level security;
alter table public.doubt_chat_messages enable row level security;

-- Profiles
create policy "Users can view own profile or admin views all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

create policy "Users can update own profile fields"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id and role = (select role from public.profiles where id = auth.uid()));

-- Subjects / Chapters / Topics (Readable by authenticated users, writable by admins)
create policy "Authenticated users read subjects" on public.subjects for select to authenticated using (true);
create policy "Admins manage subjects" on public.subjects for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Authenticated users read chapters" on public.chapters for select to authenticated using (true);
create policy "Admins manage chapters" on public.chapters for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Authenticated users read topics" on public.topics for select to authenticated using (true);
create policy "Admins manage topics" on public.topics for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Textbooks & Pages
create policy "Authenticated users read textbooks" on public.textbooks for select to authenticated using (true);
create policy "Admins manage textbooks" on public.textbooks for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Authenticated users read textbook_pages" on public.textbook_pages for select to authenticated using (true);
create policy "Admins manage textbook_pages" on public.textbook_pages for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Examinations
create policy "Students read published exams, admins read all"
  on public.examinations for select to authenticated
  using (is_published = true or public.is_admin());
create policy "Admins manage examinations"
  on public.examinations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Exam Questions & Rubrics (admins manage; students read questions only after evaluation or if admin)
create policy "Admins manage exam_questions"
  on public.exam_questions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "Students read exam_questions for evaluated submissions"
  on public.exam_questions for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.evaluation_results er
      join public.submissions s on s.id = er.submission_id
      where er.question_id = exam_questions.id and s.student_id = auth.uid()
    )
  );

create policy "Admins manage rubric_concepts"
  on public.rubric_concepts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Submissions
create policy "Students view own submissions, admins view all"
  on public.submissions for select to authenticated
  using (student_id = auth.uid() or public.is_admin());
create policy "Students create own submissions"
  on public.submissions for insert to authenticated
  with check (student_id = auth.uid());
create policy "Students update own uploaded submissions, admins update all"
  on public.submissions for update to authenticated
  using ((student_id = auth.uid() and status = 'uploaded') or public.is_admin())
  with check ((student_id = auth.uid() and status in ('uploaded', 'ocr_processing')) or public.is_admin());

-- Submission Pages
create policy "Students view own submission pages, admins view all"
  on public.submission_pages for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.submissions s where s.id = submission_pages.submission_id and s.student_id = auth.uid()
    )
  );
create policy "Students insert own submission pages"
  on public.submission_pages for insert to authenticated
  with check (
    exists (
      select 1 from public.submissions s where s.id = submission_pages.submission_id and s.student_id = auth.uid()
    )
  );
create policy "Students delete own uploaded submission pages"
  on public.submission_pages for delete to authenticated
  using (
    exists (
      select 1 from public.submissions s
      where s.id = submission_pages.submission_id and s.student_id = auth.uid() and s.status = 'uploaded'
    )
  );

-- Evaluation Results
create policy "Students view own evaluation results, admins view all"
  on public.evaluation_results for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.submissions s where s.id = evaluation_results.submission_id and s.student_id = auth.uid()
    )
  );
create policy "Admins manage evaluation results"
  on public.evaluation_results for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Doubt Chat Messages
create policy "Students manage own doubt chat messages"
  on public.doubt_chat_messages for all to authenticated
  using (student_id = auth.uid() or public.is_admin())
  with check (student_id = auth.uid());

-- ----------------------------------------------------------------------------
-- STORAGE BUCKETS
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('textbooks', 'textbooks', false, 52428800, array['application/pdf']),
  ('answer-sheets', 'answer-sheets', false, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- Storage Policies: Textbooks (admins upload/delete, authenticated users read)
create policy "Authenticated read textbooks bucket"
  on storage.objects for select to authenticated
  using (bucket_id = 'textbooks');
create policy "Admins upload textbooks bucket"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'textbooks' and public.is_admin());
create policy "Admins delete textbooks bucket"
  on storage.objects for delete to authenticated
  using (bucket_id = 'textbooks' and public.is_admin());

-- Storage Policies: Answer Sheets (students manage folder <uid>/..., admins read all)
create policy "Students read own answer sheets or admin reads all"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'answer-sheets'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );
create policy "Students upload own answer sheets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'answer-sheets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "Students delete own answer sheets"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'answer-sheets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
