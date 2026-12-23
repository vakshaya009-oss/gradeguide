-- ============================================================================
-- GradeGuide: Chapter-Wise Smart MCQ Quiz Module
-- Run this script in your Supabase SQL Editor.
-- ============================================================================

create table if not exists public.quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  chapter_id uuid references public.chapters(id) on delete set null,
  semester text,
  subject_name text,
  chapter_name text,
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  question_count integer not null check (question_count in (5, 10, 15, 20)),
  timer_minutes integer,
  source_type text not null default 'textbook' check (source_type in ('textbook', 'llm', 'hybrid')),
  questions jsonb not null default '[]'::jsonb,
  student_responses jsonb not null default '{}'::jsonb,
  correct_answers jsonb not null default '{}'::jsonb,
  score integer not null default 0,
  total_questions integer not null default 0,
  correct_count integer not null default 0,
  incorrect_count integer not null default 0,
  unanswered_count integer not null default 0,
  percentage numeric(5, 2) not null default 0,
  time_taken_seconds integer not null default 0,
  performance_status text,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_quiz_sessions_student
  on public.quiz_sessions (student_id, created_at desc);

create index if not exists idx_quiz_sessions_chapter
  on public.quiz_sessions (chapter_id);

-- Row Level Security: students can only access their own quiz records
alter table public.quiz_sessions enable row level security;

drop policy if exists "Students can view own quizzes" on public.quiz_sessions;
create policy "Students can view own quizzes"
  on public.quiz_sessions
  for select
  using (auth.uid() = student_id or public.is_admin());

drop policy if exists "Students can create own quizzes" on public.quiz_sessions;
create policy "Students can create own quizzes"
  on public.quiz_sessions
  for insert
  with check (auth.uid() = student_id);

drop policy if exists "Students can update own quizzes" on public.quiz_sessions;
create policy "Students can update own quizzes"
  on public.quiz_sessions
  for update
  using (auth.uid() = student_id)
  with check (auth.uid() = student_id);

-- Automatically log daily academic attendance when a quiz is completed
create or replace function public.record_quiz_attendance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'completed' and (old.status is distinct from 'completed') then
    if to_regclass('public.academic_attendance') is not null then
      insert into public.academic_attendance (
        student_id,
        activity_date,
        activity_type,
        completion_status,
        reference_id
      )
      values (
        new.student_id,
        coalesce(new.completed_at, now())::date,
        'practice_quiz',
        'completed',
        new.id::text
      )
      on conflict (student_id, activity_date, activity_type, reference_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_quiz_attendance on public.quiz_sessions;
create trigger trg_quiz_attendance
  after update on public.quiz_sessions
  for each row execute function public.record_quiz_attendance();
