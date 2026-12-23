import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { backendApi } from '../../lib/api';
import type { EvaluationResult } from '../../types';

export const AdminReviewQueuePage: React.FC = () => {
  const [items, setItems] = useState<EvaluationResult[]>([]);
  const [overrideMarks, setOverrideMarks] = useState<Record<string, string>>({});
  const [overrideNotes, setOverrideNotes] = useState<Record<string, string>>({});
  const [correctedOcr, setCorrectedOcr] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = async () => {
    if (!supabase) return;
    const { data } = await supabase
      .from('evaluation_results')
      .select(
        '*, exam_questions(question_text), submissions(id, student_id, subjects(name), examinations(title), profiles(full_name, email))'
      )
      .eq('flagged_for_review', true)
      .order('created_at', { ascending: false });
    const list = (data as EvaluationResult[]) || [];
    setItems(list);
    const marksSeed: Record<string, string> = {};
    const ocrSeed: Record<string, string> = {};
    list.forEach((item) => {
      marksSeed[item.id] = String(item.marks_awarded);
      ocrSeed[item.id] = item.extracted_answer || '';
    });
    setOverrideMarks(marksSeed);
    setCorrectedOcr(ocrSeed);
  };

  useEffect(() => {
    loadQueue();
  }, []);

  const handleResolve = async (item: EvaluationResult) => {
    setSavingId(item.id);
    setError(null);
    setMsg(null);
    try {
      const value = Number(overrideMarks[item.id] ?? item.marks_awarded);
      const updatedOcr =
        correctedOcr[item.id] !== undefined && correctedOcr[item.id] !== (item.extracted_answer || '')
          ? correctedOcr[item.id]
          : undefined;
      await backendApi.overrideResult(
        item.id,
        value,
        overrideNotes[item.id] || '',
        updatedOcr
      );
      setMsg(`Manual review saved for Q${item.question_number}. Submission totals recalculated.`);
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save override.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {msg}
        </div>
      )}

      {items.length === 0 ? (
        <div className="card flex flex-col items-center justify-center p-12 text-center">
          <CheckCircle2 className="h-9 w-9 text-emerald-500" />
          <p className="mt-2 text-sm font-semibold text-ink-900">Review queue is clear</p>
          <p className="mt-1 text-xs text-ink-500">
            No unclear handwriting or ambiguous answers are awaiting manual review.
          </p>
        </div>
      ) : (
        items.map((item) => (
          <div
            key={item.id}
            className="card space-y-4 border-l-4 border-l-amber-400 p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-ink-500">
                  {item.submissions?.subjects?.name || 'Subject'} ·{' '}
                  {item.submissions?.examinations?.title || 'Exam'} ·{' '}
                  {item.submissions?.profiles?.full_name ||
                    item.submissions?.profiles?.email ||
                    'Student'}
                </p>
                <h3 className="mt-1 text-base font-semibold text-ink-900">
                  Q{item.question_number}: {item.exam_questions?.question_text}
                </h3>
              </div>
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                Engine Score: {item.marks_awarded} / {item.max_marks}
              </span>
            </div>

            {item.flag_reasons?.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <ul className="list-inside list-disc space-y-0.5">
                  {item.flag_reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-ink-200 bg-ink-50 p-3">
                <p className="text-[10px] font-bold uppercase text-ink-500">
                  OCR Student Answer (Editable)
                </p>
                <textarea
                  rows={4}
                  value={correctedOcr[item.id] ?? ''}
                  onChange={(e) =>
                    setCorrectedOcr((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  placeholder="(Empty — type corrected text if needed)"
                  className="mt-1.5 w-full rounded-md border border-ink-200 bg-white p-2 text-xs text-ink-800 focus:border-ink-500 focus:outline-none"
                />
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                <p className="text-[10px] font-bold uppercase text-emerald-700">
                  Textbook Reference Answer
                </p>
                <p className="mt-1 whitespace-pre-wrap font-serif text-xs text-ink-800">
                  {item.textbook_reference_answer}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-3 border-t border-ink-100 pt-3">
              <div>
                <label className="label-text">Final Marks (max {item.max_marks})</label>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  max={item.max_marks}
                  value={overrideMarks[item.id] ?? ''}
                  onChange={(e) =>
                    setOverrideMarks((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  className="input-field w-28"
                />
              </div>
              <div className="min-w-[220px] flex-1">
                <label className="label-text">Examiner Review Notes</label>
                <input
                  type="text"
                  value={overrideNotes[item.id] ?? ''}
                  onChange={(e) =>
                    setOverrideNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  placeholder="Optional justification for verified score..."
                  className="input-field"
                />
              </div>
              <button
                type="button"
                onClick={() => handleResolve(item)}
                disabled={savingId === item.id}
                className="btn-primary"
              >
                {savingId === item.id ? 'Saving...' : 'Approve & Save Score'}
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
};
