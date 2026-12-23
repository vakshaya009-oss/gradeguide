-- ============================================================================
-- GradeGuide: Daily Academic Attendance & Streak Tracker
-- Run this script in your Supabase SQL Editor.
-- ============================================================================

create table if not exists public.academic_attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  activity_date date not null,
  activity_type text not null check (
    activity_type in (
      'exam_submission',
      'practice_quiz',
      'mock_test',
      'revision_session'
    )
  ),
  completion_status text not null default 'completed' check (
    completion_status in ('completed', 'incomplete')
  ),
  reference_id text not null default '',
  created_at timestamptz not null default now(),
  constraint uq_attendance_activity unique (student_id, activity_date, activity_type, reference_id)
);

create index if not exists idx_academic_attendance_student_date
  on public.academic_attendance (student_id, activity_date desc);

-- Enable Row Level Security (students can only view their own attendance)
alter table public.academic_attendance enable row level security;

drop policy if exists "Students can view own attendance" on public.academic_attendance;
create policy "Students can view own attendance"
  on public.academic_attendance
  for select
  using (auth.uid() = student_id or public.is_admin());

drop policy if exists "Students can record own completed attendance" on public.academic_attendance;
create policy "Students can record own completed attendance"
  on public.academic_attendance
  for insert
  with check (
    auth.uid() = student_id
    and activity_date <= current_date
    and completion_status = 'completed'
  );

-- Automatically record attendance when a student submits an examination
create or replace function public.record_submission_attendance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.academic_attendance (
    student_id,
    activity_date,
    activity_type,
    completion_status,
    reference_id
  )
  values (
    new.student_id,
    coalesce(new.submitted_at, now())::date,
    'exam_submission',
    'completed',
    new.id::text
  )
  on conflict (student_id, activity_date, activity_type, reference_id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_submission_attendance on public.submissions;
create trigger trg_submission_attendance
  after insert on public.submissions
  for each row execute function public.record_submission_attendance();
