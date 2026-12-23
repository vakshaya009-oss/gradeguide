import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { SubmissionStatusBadge } from '../components/StatusBadge';
import { AttendanceTracker } from '../components/AttendanceTracker';
import type { Submission } from '../types';

export const DashboardPage: React.FC = () => {
  const { user, profile, configured } = useAuth();
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!supabase || !user) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const { data } = await supabase!
          .from('submissions')
          .select('*, subjects(name, code), examinations(title, exam_code, exam_date)')
          .eq('student_id', user.id)
          .order('submitted_at', { ascending: false });
        if (!cancelled) {
          setSubmissions((data as Submission[]) || []);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();

    // Auto-refresh dashboard graphs & history when an evaluation completes
    const channel = supabase
      .channel(`student-submissions-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'submissions',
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

  const evaluated = useMemo(
    () =>
      submissions.filter(
        (s) =>
          ['evaluated', 'needs_review', 'reviewed'].includes(s.status) &&
          s.percentage !== null &&
          s.percentage !== undefined
      ),
    [submissions]
  );

  const overallPercentage = useMemo(() => {
    if (evaluated.length === 0) return null;
    const sum = evaluated.reduce((acc, s) => acc + Number(s.percentage ?? 0), 0);
    return Number((sum / evaluated.length).toFixed(2));
  }, [evaluated]);

  const subjectStats = useMemo(() => {
    const map = new Map<string, { subject: string; totalPct: number; count: number }>();
    for (const s of evaluated) {
      const name = s.subjects?.name || 'Unknown Subject';
      const entry = map.get(name) || { subject: name, totalPct: 0, count: 0 };
      entry.totalPct += Number(s.percentage ?? 0);
      entry.count += 1;
      map.set(name, entry);
    }
    return Array.from(map.values()).map((entry) => ({
      subject: entry.subject,
      average: Number((entry.totalPct / entry.count).toFixed(1)),
      exams: entry.count,
    }));
  }, [evaluated]);

  const belowSeventy = useMemo(
    () => subjectStats.filter((s) => s.average < 70),
    [subjectStats]
  );

  const improvementTrend = useMemo(() => {
    return [...evaluated]
      .sort(
        (a, b) =>
          new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime()
      )
      .map((s, idx) => ({
        label: s.examinations?.exam_code || `Exam ${idx + 1}`,
        exam: s.examinations?.title || `Submission ${idx + 1}`,
        percentage: Number(s.percentage ?? 0),
        date: new Date(s.submitted_at).toLocaleDateString(),
      }));
  }, [evaluated]);

  const improvementDelta = useMemo(() => {
    if (improvementTrend.length < 2) return null;
    const first = improvementTrend[0].percentage;
    const last = improvementTrend[improvementTrend.length - 1].percentage;
    return Number((last - first).toFixed(1));
  }, [improvementTrend]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900">
            {profile?.full_name ? `Welcome back, ${profile.full_name}` : 'Academic Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            {profile?.grade_level || profile?.institution
              ? [profile.grade_level, profile.institution].filter(Boolean).join(' · ')
              : 'Real-time evaluation metrics driven strictly by textbook rubrics.'}
          </p>
        </div>
        <Link to="/submit" className="btn-primary">
          <Upload className="h-4 w-4" /> Submit Answer Sheet
        </Link>
      </div>

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            Overall Percentage
          </p>
          <p className="mt-2 text-3xl font-bold text-ink-900">
            {overallPercentage !== null ? `${overallPercentage}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-500">
            Across {evaluated.length} evaluated examination{evaluated.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            Subjects Below 70%
          </p>
          <p
            className={`mt-2 text-3xl font-bold ${
              belowSeventy.length > 0 ? 'text-red-600' : 'text-emerald-600'
            }`}
          >
            {evaluated.length > 0 ? belowSeventy.length : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-500">
            {belowSeventy.length > 0
              ? 'Needs focused textbook revision'
              : 'No weak subjects flagged'}
          </p>
        </div>

        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            Improvement Trend
          </p>
          <p
            className={`mt-2 text-3xl font-bold ${
              improvementDelta === null
                ? 'text-ink-900'
                : improvementDelta >= 0
                  ? 'text-emerald-600'
                  : 'text-red-600'
            }`}
          >
            {improvementDelta !== null
              ? `${improvementDelta >= 0 ? '+' : ''}${improvementDelta}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-500">Change from first to latest exam</p>
        </div>

        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            Student Profile
          </p>
          <p className="mt-2 truncate text-lg font-semibold text-ink-900">
            {profile?.student_id_code || 'Unassigned ID'}
          </p>
          <Link
            to="/profile"
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-ink-700 hover:text-ink-900"
          >
            Manage profile <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {/* Daily Academic Attendance & Streak Tracker */}
      <AttendanceTracker submissions={submissions} />

      {/* Subjects Below 70 Alert */}
      {belowSeventy.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">
              <h2 className="text-sm font-semibold text-red-900">
                Subjects Scoring Below 70%
              </h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {belowSeventy.map((s) => (
                  <span
                    key={s.subject}
                    className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-800"
                  >
                    {s.subject}: <strong>{s.average}%</strong>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-4 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-ink-600" />
            <h2 className="text-sm font-semibold text-ink-900">Subject-Wise Performance</h2>
          </div>
          {subjectStats.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-ink-200 text-center text-sm text-ink-500">
              {configured
                ? 'No evaluated examinations yet. Submit an answer sheet to see real subject scores.'
                : 'Connect Supabase to display real subject-wise evaluation graphs.'}
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjectStats}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="subject" tick={{ fontSize: 12 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} unit="%" />
                  <Tooltip />
                  <ReferenceLine y={70} stroke="#dc2626" strokeDasharray="4 4" label="70%" />
                  <Bar dataKey="average" fill="#1f2532" radius={[6, 6, 0, 0]} name="Avg %" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-ink-600" />
            <h2 className="text-sm font-semibold text-ink-900">Improvement Tracking</h2>
          </div>
          {improvementTrend.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-ink-200 text-center text-sm text-ink-500">
              {configured
                ? 'Complete at least one evaluation to start tracking score progression.'
                : 'Connect Supabase to track improvement across examinations.'}
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={improvementTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} unit="%" />
                  <Tooltip />
                  <ReferenceLine y={70} stroke="#d97706" strokeDasharray="4 4" />
                  <Line
                    type="monotone"
                    dataKey="percentage"
                    stroke="#059669"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    name="Score %"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Recent Evaluation History */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-ink-600" />
            <h2 className="text-sm font-semibold text-ink-900">Recent Evaluation History</h2>
          </div>
          <Link to="/history" className="text-xs font-medium text-ink-700 hover:text-ink-900">
            View all
          </Link>
        </div>

        {loading ? (
          <div className="p-6 text-sm text-ink-500">Loading evaluation history...</div>
        ) : submissions.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-500">
            No submissions recorded yet. We never show placeholder or fake evaluation results.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50 text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-5 py-3">Subject</th>
                  <th className="px-5 py-3">Examination</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Marks</th>
                  <th className="px-5 py-3">Percentage</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {submissions.slice(0, 6).map((s) => (
                  <tr key={s.id} className="hover:bg-ink-50/60">
                    <td className="px-5 py-3 font-medium text-ink-900">
                      {s.subjects?.name || '—'}
                    </td>
                    <td className="px-5 py-3 text-ink-700">{s.examinations?.title || '—'}</td>
                    <td className="px-5 py-3 text-ink-500">
                      {new Date(s.submitted_at).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3 font-medium text-ink-900">
                      {s.total_marks_awarded !== null && s.total_max_marks !== null
                        ? `${s.total_marks_awarded} / ${s.total_max_marks}`
                        : '—'}
                    </td>
                    <td className="px-5 py-3 font-semibold text-ink-900">
                      {s.percentage !== null ? `${s.percentage}%` : '—'}
                    </td>
                    <td className="px-5 py-3">
                      <SubmissionStatusBadge status={s.status} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        to={`/results/${s.id}`}
                        className="text-xs font-semibold text-ink-900 underline-offset-2 hover:underline"
                      >
                        Open Result
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
