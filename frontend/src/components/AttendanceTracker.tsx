import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  Check,
  Flame,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import type { AcademicAttendance, Submission } from '../types';

interface AttendanceTrackerProps {
  submissions: Submission[];
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getMotivationalMessage(streak: number): { title: string; subtitle: string } {
  if (streak >= 30) {
    return {
      title: 'Unstoppable 30-Day Scholar!',
      subtitle: 'A full month of consistent academic effort. Incredible discipline!',
    };
  }
  if (streak >= 14) {
    return {
      title: 'Two-Week Momentum!',
      subtitle: '14+ consecutive days of real progress. Keep pushing higher!',
    };
  }
  if (streak >= 7) {
    return {
      title: 'One-Week Streak Achieved!',
      subtitle: 'Seven days strong. Consistency turns preparation into mastery.',
    };
  }
  if (streak >= 3) {
    return {
      title: 'Great Habit Building!',
      subtitle: `${streak} days in a row. Submit another exam or practice session tomorrow!`,
    };
  }
  if (streak >= 1) {
    return {
      title: 'Streak Started!',
      subtitle: 'You showed up today. Come back tomorrow to keep your streak alive.',
    };
  }
  return {
    title: 'Start Your Streak Today',
    subtitle: 'Submit an exam or complete a practice quiz to light up your first green box.',
  };
}

const ACTIVITY_LABELS: Record<string, string> = {
  exam_submission: 'Exam Submission',
  practice_quiz: 'Practice Quiz',
  mock_test: 'Mock Test',
  revision_session: 'Revision Session',
};

const CONFETTI_COLORS = ['#7c3aed', '#06b6d4', '#ec4899', '#10b981', '#f59e0b', '#6366f1'];

const CONFETTI_PIECES = Array.from({ length: 14 }, (_, i) => {
  const angle = -150 + (i * 120) / 13;
  const dist = 42 + (i % 4) * 18;
  const rad = (angle * Math.PI) / 180;
  return {
    id: i,
    cx: `${Math.round(Math.cos(rad) * dist)}px`,
    cy: `${Math.round(Math.sin(rad) * dist)}px`,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    delay: `${(i % 5) * 35}ms`,
  };
});

const BoyThrowingPapers: React.FC = () => (
  <svg
    viewBox="0 0 64 64"
    className="pointer-events-none absolute -top-9 left-1/2 z-20 h-10 w-10 -translate-x-1/2 drop-shadow-sm"
    aria-hidden="true"
  >
    {/* Head */}
    <circle cx="32" cy="18" r="9" fill="#f6c79c" />
    {/* Hair */}
    <path d="M23 17c1-7 6-10 11-10 4 0 7 3 8 8-3-2-6-2-9-1-4 1-7 2-10 3z" fill="#3b1d0a" />
    {/* Eyes & smile */}
    <circle cx="29" cy="18" r="1.3" fill="#1f2937" />
    <circle cx="35" cy="18" r="1.3" fill="#1f2937" />
    <path d="M29.5 22c1.5 1.5 3.5 1.5 5 0" fill="none" stroke="#7c2d12" strokeWidth="1.2" strokeLinecap="round" />
    {/* Shirt */}
    <path d="M23 28h18l2 16H21l2-16z" fill="#06b6d4" rx="4" />
    {/* Arms raised throwing papers */}
    <path d="M23 30L12 18" stroke="#f6c79c" strokeWidth="4" strokeLinecap="round" />
    <path d="M41 30L52 17" stroke="#f6c79c" strokeWidth="4" strokeLinecap="round" />
    {/* Little colourful papers leaving hands */}
    <rect x="6" y="10" width="5" height="6" rx="1" fill="#ec4899" transform="rotate(-25 8 13)" />
    <rect x="52" y="9" width="5" height="6" rx="1" fill="#f59e0b" transform="rotate(22 54 12)" />
    <rect x="16" y="6" width="4" height="5" rx="1" fill="#7c3aed" transform="rotate(-12 18 8)" />
    <rect x="44" y="6" width="4" height="5" rx="1" fill="#10b981" transform="rotate(15 46 8)" />
    {/* Legs */}
    <rect x="25" y="44" width="5" height="12" rx="2" fill="#312e81" />
    <rect x="34" y="44" width="5" height="12" rx="2" fill="#312e81" />
  </svg>
);

export const AttendanceTracker: React.FC<AttendanceTrackerProps> = ({ submissions }) => {
  const { user } = useAuth();
  const [records, setRecords] = useState<AcademicAttendance[]>([]);
  const [loading, setLoading] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [celebratingDay, setCelebratingDay] = useState<string | null>(null);
  const prevActiveKeysRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!supabase || !user) return;
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase!
          .from('academic_attendance')
          .select('id, student_id, activity_date, activity_type, completion_status, reference_id, created_at')
          .eq('student_id', user.id)
          .eq('completion_status', 'completed')
          .order('activity_date', { ascending: false });

        if (cancelled) return;

        if (error) {
          setTableMissing(true);
          setRecords([]);
        } else {
          setTableMissing(false);
          setRecords((data as AcademicAttendance[]) || []);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();

    const channel = supabase
      .channel(`student-attendance-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'academic_attendance',
          filter: `student_id=eq.${user.id}`,
        },
        () => {
          load();
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase?.removeChannel(channel);
    };
  }, [user]);

  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const todayKey = useMemo(() => toLocalDateKey(today), [today]);

  // Build deduplicated map of local calendar date -> activity types
  // Combines real Supabase `academic_attendance` records with real `submissions`
  // (so exams submitted before running the migration still count accurately).
  const activeDayMap = useMemo(() => {
    const map = new Map<string, Set<string>>();

    const addDay = (key: string, activityType: string) => {
      if (!key || key > todayKey) return; // Never award attendance for future dates
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(ACTIVITY_LABELS[activityType] || activityType);
    };

    for (const r of records) {
      if (r.completion_status !== 'completed') continue;
      addDay(r.activity_date, r.activity_type);
    }

    for (const s of submissions) {
      if (!s.submitted_at) continue;
      const key = toLocalDateKey(new Date(s.submitted_at));
      addDay(key, 'exam_submission');
    }

    return map;
  }, [records, submissions, todayKey]);

  const sortedActiveKeys = useMemo(
    () => Array.from(activeDayMap.keys()).sort(),
    [activeDayMap]
  );

  // Trigger celebratory confetti only when a new attendance day is recorded after initial load
  useEffect(() => {
    const currentSet = new Set(sortedActiveKeys);
    if (prevActiveKeysRef.current === null) {
      if (!loading) prevActiveKeysRef.current = currentSet;
      return;
    }
    let newlyRecorded: string | null = null;
    for (const key of currentSet) {
      if (!prevActiveKeysRef.current.has(key)) {
        newlyRecorded = key;
        break;
      }
    }
    prevActiveKeysRef.current = currentSet;
    if (newlyRecorded) {
      setCelebratingDay(newlyRecorded);
      const timer = window.setTimeout(() => setCelebratingDay(null), 1100);
      return () => window.clearTimeout(timer);
    }
  }, [sortedActiveKeys, loading]);

  // Last 30 calendar days (oldest -> newest)
  const last30Days = useMemo(() => {
    const days: {
      key: string;
      dayNum: number;
      shortDate: string;
      weekday: string;
      active: boolean;
      activities: string[];
      isToday: boolean;
    }[] = [];

    for (let i = 29; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = toLocalDateKey(d);
      const acts = activeDayMap.get(key);
      days.push({
        key,
        dayNum: d.getDate(),
        shortDate: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
        active: Boolean(acts),
        activities: acts ? Array.from(acts) : [],
        isToday: key === todayKey,
      });
    }
    return days;
  }, [today, todayKey, activeDayMap]);

  const activeLast30 = useMemo(
    () => last30Days.filter((d) => d.active).length,
    [last30Days]
  );

  const attendancePct30 = useMemo(
    () => Math.round((activeLast30 / 30) * 100),
    [activeLast30]
  );

  // Current consecutive-day streak (using student's local date)
  const currentStreak = useMemo(() => {
    let streak = 0;
    const cursor = new Date(today);
    const todayActive = activeDayMap.has(todayKey);

    if (!todayActive) {
      cursor.setDate(cursor.getDate() - 1);
    }

    while (activeDayMap.has(toLocalDateKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }, [activeDayMap, today, todayKey]);

  // Longest consecutive-day streak across all recorded dates
  const longestStreak = useMemo(() => {
    if (sortedActiveKeys.length === 0) return 0;
    let best = 1;
    let run = 1;

    for (let i = 1; i < sortedActiveKeys.length; i++) {
      const prev = parseDateKey(sortedActiveKeys[i - 1]);
      const curr = parseDateKey(sortedActiveKeys[i]);
      const diffDays = Math.round((curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays === 1) {
        run += 1;
        if (run > best) best = run;
      } else if (diffDays > 1) {
        run = 1;
      }
    }
    return best;
  }, [sortedActiveKeys]);

  // Current month & last 4 months statistics
  const currentMonthStats = useMemo(() => {
    const year = today.getFullYear();
    const month = today.getMonth();
    const elapsedDays = today.getDate();
    let activeCount = 0;
    for (const key of sortedActiveKeys) {
      const d = parseDateKey(key);
      if (d.getFullYear() === year && d.getMonth() === month) {
        activeCount += 1;
      }
    }
    return {
      label: today.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      activeDays: activeCount,
      elapsedDays,
      percentage: elapsedDays > 0 ? Math.round((activeCount / elapsedDays) * 100) : 0,
    };
  }, [sortedActiveKeys, today]);

  const monthlyChartData = useMemo(() => {
    const data: { month: string; activeDays: number }[] = [];
    for (let offset = 3; offset >= 0; offset--) {
      const d = new Date(today.getFullYear(), today.getMonth() - offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      let count = 0;
      for (const key of sortedActiveKeys) {
        const kd = parseDateKey(key);
        if (kd.getFullYear() === y && kd.getMonth() === m) count += 1;
      }
      data.push({
        month: d.toLocaleDateString(undefined, { month: 'short' }),
        activeDays: count,
      });
    }
    return data;
  }, [sortedActiveKeys, today]);

  const motivation = getMotivationalMessage(currentStreak);

  return (
    <section className="card p-5 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarCheck2 className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-semibold text-ink-900">
              Daily Academic Attendance & Streak Tracker
            </h2>
          </div>
          <p className="mt-1 text-xs text-ink-500">
            Last 30 days · Counted only for completed exams or practice quizzes (each day counted once).
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
          <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
          <span>{motivation.title}</span>
        </div>
      </div>

      {/* Stats Row */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-ink-200 bg-ink-50/50 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink-500">
            <Flame className="h-3.5 w-3.5 text-orange-500" />
            Current Streak
          </div>
          <p className="mt-1.5 text-2xl font-bold text-ink-900">
            {currentStreak} <span className="text-sm font-medium text-ink-500">day{currentStreak === 1 ? '' : 's'}</span>
          </p>
        </div>

        <div className="rounded-lg border border-ink-200 bg-ink-50/50 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink-500">
            <Trophy className="h-3.5 w-3.5 text-amber-500" />
            Longest Streak
          </div>
          <p className="mt-1.5 text-2xl font-bold text-ink-900">
            {longestStreak} <span className="text-sm font-medium text-ink-500">day{longestStreak === 1 ? '' : 's'}</span>
          </p>
        </div>

        <div className="rounded-lg border border-ink-200 bg-ink-50/50 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink-500">
            <CalendarCheck2 className="h-3.5 w-3.5 text-emerald-600" />
            Total Active Days
          </div>
          <p className="mt-1.5 text-2xl font-bold text-ink-900">
            {sortedActiveKeys.length}
          </p>
        </div>

        <div className="rounded-lg border border-ink-200 bg-ink-50/50 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink-500">
            <Target className="h-3.5 w-3.5 text-blue-600" />
            30-Day Attendance
          </div>
          <p className="mt-1.5 text-2xl font-bold text-ink-900">
            {attendancePct30}%
          </p>
        </div>
      </div>

      {/* Main Content: 30-Day Calendar + Monthly Stats */}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        {/* 30-Day Square Calendar */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-between text-xs text-ink-500">
            <span className="font-medium text-ink-700">
              30-Day Activity Calendar ({activeLast30}/30 active)
            </span>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="inline-flex h-3 w-3 items-center justify-center rounded-sm bg-emerald-500 text-white">
                  <Check className="h-2 w-2" strokeWidth={3} />
                </span>
                Active
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-sm bg-ink-200" />
                Missed
              </span>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-6 gap-2 sm:grid-cols-10">
            {last30Days.map((day) => (
              <div
                key={day.key}
                title={
                  day.active
                    ? `${day.shortDate} (${day.weekday}): Completed — ${day.activities.join(', ')}`
                    : `${day.shortDate} (${day.weekday}): No academic activity`
                }
                className={`group relative flex aspect-square flex-col items-center justify-center rounded-md border text-[10px] font-medium transition-transform hover:scale-105 ${
                  day.active
                    ? 'border-emerald-600 bg-emerald-500 text-white shadow-sm'
                    : 'border-ink-200 bg-ink-100 text-ink-500'
                } ${day.isToday ? 'ring-2 ring-ink-900 ring-offset-1' : ''}`}
              >
                {day.active ? (
                  <Check className="h-4 w-4" strokeWidth={3} />
                ) : (
                  <span>{day.dayNum}</span>
                )}
                {day.isToday && (celebratingDay === day.key || day.active) && (
                  <>
                    <BoyThrowingPapers />
                    <div className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden="true">
                    {CONFETTI_PIECES.map((piece) => (
                      <span
                        key={piece.id}
                        className="am-confetti-piece"
                        style={
                          {
                            left: '50%',
                            top: '30%',
                            backgroundColor: piece.color,
                            animationDelay: piece.delay,
                            '--cx': piece.cx,
                            '--cy': piece.cy,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>

          <p className="mt-3 text-xs text-ink-500">{motivation.subtitle}</p>
          {tableMissing && (
            <p className="mt-2 text-[11px] text-amber-700">
              Showing real exam submissions. Run <code className="font-mono">supabase/attendance_tracker.sql</code> in Supabase to enable full quiz &amp; revision attendance tracking.
            </p>
          )}
          {loading && (
            <p className="mt-1 text-[11px] text-ink-400">Syncing attendance records...</p>
          )}
        </div>

        {/* Monthly Statistics */}
        <div className="flex flex-col justify-between rounded-lg border border-ink-200 bg-ink-50/40 p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Monthly Stats
            </p>
            <p className="mt-1 text-sm font-semibold text-ink-900">
              {currentMonthStats.label}
            </p>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-ink-900">
                {currentMonthStats.percentage}%
              </span>
              <span className="text-xs text-ink-500">
                {currentMonthStats.activeDays}/{currentMonthStats.elapsedDays} days
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-ink-200">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.min(100, currentMonthStats.percentage)}%` }}
              />
            </div>
          </div>

          <div className="mt-4 h-28 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                <Tooltip
                  formatter={(value: number) => [`${value} active day${value === 1 ? '' : 's'}`, 'Attendance']}
                />
                <Bar dataKey="activeDays" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
};
