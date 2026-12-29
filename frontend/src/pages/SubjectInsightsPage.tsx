import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  LineChart as LineChartIcon,
  Sparkles,
  TrendingUp,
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
import type { Submission } from '../types';

export const SubjectInsightsPage: React.FC = () => {
  const { user, configured } = useAuth();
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
    return () => {
      cancelled = true;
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

  const subjectStats = useMemo(() => {
    const map = new Map<
      string,
      {
        subject: string;
        totalPct: number;
        totalAwarded: number;
        totalMax: number;
        count: number;
      }
    >();
    for (const s of evaluated) {
      const name = s.subjects?.name || 'Unknown Subject';
      const entry = map.get(name) || {
        subject: name,
        totalPct: 0,
        totalAwarded: 0,
        totalMax: 0,
        count: 0,
      };
      entry.totalPct += Number(s.percentage ?? 0);
      entry.totalAwarded += Number(s.total_marks_awarded ?? 0);
      entry.totalMax += Number(s.total_max_marks ?? 0);
      entry.count += 1;
      map.set(name, entry);
    }
    return Array.from(map.values())
      .map((entry) => ({
        subject: entry.subject,
        average: Number((entry.totalPct / entry.count).toFixed(1)),
        marksAwarded: Number(entry.totalAwarded.toFixed(1)),
        maxMarks: Number(entry.totalMax.toFixed(1)),
        exams: entry.count,
      }))
      .sort((a, b) => a.average - b.average);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-ink-900">
            <LineChartIcon className="h-6 w-6 text-violet-600" />
            Subject Insights
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Detailed subject-wise performance, marks, trends, and areas below 70% that need more practice.
          </p>
        </div>
        <Link to="/quiz" className="btn-primary">
          <Sparkles className="h-4 w-4" /> Go to Practice
        </Link>
      </div>

      {/* Subjects Below 70% */}
      <div className="rounded-2xl border border-rose-200 bg-gradient-to-r from-rose-50 via-white to-violet-50 p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="flex-1">
            <h2 className="text-sm font-semibold text-ink-900">
              Subjects Below 70% ({belowSeventy.length})
            </h2>
            {loading ? (
              <p className="mt-2 text-xs text-ink-500">Loading subject insights...</p>
            ) : belowSeventy.length === 0 ? (
              <p className="mt-1.5 text-xs text-emerald-700">
                {evaluated.length > 0
                  ? 'Great work! None of your evaluated subjects are currently below 70%.'
                  : 'No evaluated examinations yet. Submit an answer sheet to see subject insights.'}
              </p>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {belowSeventy.map((s) => (
                  <div
                    key={s.subject}
                    className="rounded-xl border border-rose-200 bg-white/95 p-3.5 shadow-sm"
                  >
                    <p className="text-sm font-semibold text-ink-900">{s.subject}</p>
                    <div className="mt-1.5 flex items-baseline justify-between">
                      <span className="text-2xl font-bold text-rose-600">{s.average}%</span>
                      <span className="text-xs text-ink-500">
                        {s.marksAwarded} / {s.maxMarks} marks
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-ink-500">
                      Based on {s.exams} evaluated exam{s.exams === 1 ? '' : 's'}
                    </p>
                    <Link
                      to="/quiz"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900"
                    >
                      Practice this subject <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Graphs */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-4 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-violet-600" />
            <h2 className="text-sm font-semibold text-ink-900">Subject-Wise Performance</h2>
          </div>
          {subjectStats.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-violet-200 text-center text-sm text-ink-500">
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
                  <ReferenceLine y={70} stroke="#e11d48" strokeDasharray="4 4" label="70%" />
                  <Bar dataKey="average" fill="#7c3aed" radius={[6, 6, 0, 0]} name="Avg %" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-cyan-600" />
            <h2 className="text-sm font-semibold text-ink-900">Performance Trend</h2>
          </div>
          {improvementTrend.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-violet-200 text-center text-sm text-ink-500">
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
                    stroke="#06b6d4"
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

      {/* Subject Breakdown Table */}
      {subjectStats.length > 0 && (
        <div className="card overflow-hidden">
          <div className="border-b border-violet-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-ink-900">All Subjects Summary</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-violet-50/70 text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-5 py-3">Subject</th>
                  <th className="px-5 py-3">Exams</th>
                  <th className="px-5 py-3">Marks</th>
                  <th className="px-5 py-3">Average %</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-violet-100/70">
                {subjectStats.map((s) => (
                  <tr key={s.subject} className="hover:bg-violet-50/40">
                    <td className="px-5 py-3 font-medium text-ink-900">{s.subject}</td>
                    <td className="px-5 py-3 text-ink-600">{s.exams}</td>
                    <td className="px-5 py-3 text-ink-700">
                      {s.marksAwarded} / {s.maxMarks}
                    </td>
                    <td className="px-5 py-3 font-semibold text-ink-900">{s.average}%</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          s.average < 70
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        <span aria-hidden="true">{s.average < 70 ? '🌱' : '🌟'}</span>
                        {s.average < 70 ? 'Needs Practice' : 'On Track'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
