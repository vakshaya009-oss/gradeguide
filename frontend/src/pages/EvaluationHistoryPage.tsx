import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { SubmissionStatusBadge } from '../components/StatusBadge';
import type { Submission } from '../types';

export const EvaluationHistoryPage: React.FC = () => {
  const { user } = useAuth();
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Evaluation History</h1>
        <p className="mt-1 text-sm text-ink-500">
          Every past submission, OCR confidence score, and deterministic grading result.
        </p>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-ink-500">Loading history...</div>
        ) : submissions.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <History className="h-8 w-8 text-ink-300" />
            <p className="mt-2 text-sm font-medium text-ink-700">No evaluations found</p>
            <p className="mt-1 text-xs text-ink-500">
              Submit an answer sheet to generate your first textbook-based evaluation report.
            </p>
            <Link to="/submit" className="btn-primary mt-4">
              Submit Answer Sheet
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50 text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-5 py-3">Subject</th>
                  <th className="px-5 py-3">Examination</th>
                  <th className="px-5 py-3">Submitted</th>
                  <th className="px-5 py-3">OCR Conf.</th>
                  <th className="px-5 py-3">Score</th>
                  <th className="px-5 py-3">Percentage</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {submissions.map((s) => (
                  <tr key={s.id} className="hover:bg-ink-50/70">
                    <td className="px-5 py-3 font-medium text-ink-900">
                      {s.subjects?.name || '—'}
                    </td>
                    <td className="px-5 py-3 text-ink-700">{s.examinations?.title || '—'}</td>
                    <td className="px-5 py-3 text-ink-500">
                      {new Date(s.submitted_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-3 text-ink-600">
                      {s.average_ocr_confidence !== null
                        ? `${Math.round(Number(s.average_ocr_confidence) * 100)}%`
                        : '—'}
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
                        className="text-xs font-semibold text-ink-900 hover:underline"
                      >
                        View Details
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
