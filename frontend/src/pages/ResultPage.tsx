import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ListChecks,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { backendApi } from '../lib/api';
import { HighlightBadge, SubmissionStatusBadge } from '../components/StatusBadge';
import type { EvaluationResult, HighlightColor, Submission } from '../types';

const cardBorderByHighlight: Record<HighlightColor, string> = {
  green: 'border-emerald-300 bg-emerald-50/40',
  red: 'border-red-300 bg-red-50/40',
  yellow: 'border-amber-300 bg-amber-50/50',
};

function getFriendlyAccuracyIndicator(marksAwarded: number, maxMarks: number, highlight: HighlightColor) {
  const ratio = maxMarks > 0 ? marksAwarded / maxMarks : 0;
  const ratingOutOf5 = Math.max(0, Math.min(5, Math.round(ratio * 5)));
  if (highlight === 'green' || ratio >= 0.9) {
    return { emoji: '🌟', rating: `${Math.max(ratingOutOf5, 5)}/5`, label: 'Excellent accuracy', className: 'bg-emerald-100 text-emerald-900 border-emerald-200' };
  }
  if (ratio >= 0.7) {
    return { emoji: '😊', rating: `${Math.max(ratingOutOf5, 4)}/5`, label: 'Good understanding', className: 'bg-teal-100 text-teal-900 border-teal-200' };
  }
  if (highlight === 'yellow' || ratio >= 0.45) {
    return { emoji: '👍', rating: `${ratingOutOf5 || 3}/5`, label: 'Almost there', className: 'bg-amber-100 text-amber-900 border-amber-200' };
  }
  if (ratio > 0) {
    return { emoji: '🌱', rating: `${ratingOutOf5 || 2}/5`, label: 'Keep practising', className: 'bg-orange-100 text-orange-900 border-orange-200' };
  }
  return { emoji: '💡', rating: '1/5', label: 'Needs improvement', className: 'bg-rose-100 text-rose-900 border-rose-200' };
}

export const ResultPage: React.FC = () => {
  const { submissionId } = useParams();
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [results, setResults] = useState<EvaluationResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [extractingOcr, setExtractingOcr] = useState(false);
  const [ocrMessage, setOcrMessage] = useState<string | null>(null);
  const [smartChecking, setSmartChecking] = useState(false);
  const [smartResults, setSmartResults] = useState<
    Array<{
      label: string;
      student_answer: string;
      status: 'correct' | 'partial' | 'incorrect';
      highlight_color: 'green' | 'yellow' | 'red';
      correct_answer: string;
      explanation: string;
      answer_source: 'textbook' | 'llm' | 'hybrid';
    }> | null
  >(null);

  const loadData = async () => {
    if (!supabase || !submissionId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data: subData, error: subErr } = await supabase
        .from('submissions')
        .select('*, subjects(name, code), examinations(title, exam_code, exam_date)')
        .eq('id', submissionId)
        .maybeSingle();
      if (subErr) throw subErr;
      setSubmission(subData as Submission | null);

      const { data: resData, error: resErr } = await supabase
        .from('evaluation_results')
        .select('*, exam_questions(question_text)')
        .eq('submission_id', submissionId)
        .order('question_number');
      if (resErr) throw resErr;
      setResults((resData as EvaluationResult[]) || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load evaluation report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [submissionId]);

  const handleRunOcrOnly = async () => {
    if (!submissionId) return;
    setExtractingOcr(true);
    setError(null);
    setOcrMessage(null);
    try {
      const res = await backendApi.extractSubmissionOcr(submissionId);
      setOcrMessage(
        `OCR complete (${res.segmented_answers.length} question segment(s) detected, avg confidence ${Math.round(res.average_ocr_confidence * 100)}%). No marks were decided.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR extraction failed.');
    } finally {
      setExtractingOcr(false);
    }
  };

  const handleRerunEvaluation = async () => {
    if (!submissionId) return;
    setRetrying(true);
    setError(null);
    try {
      await backendApi.evaluateSubmission(submissionId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-evaluation failed.');
    } finally {
      setRetrying(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-sm text-ink-500">Loading evaluation report...</div>;
  }

  if (!submission) {
    return (
      <div className="card p-8 text-center">
        <p className="text-sm font-medium text-ink-700">Evaluation report not found.</p>
        <Link to="/history" className="btn-secondary mt-4">
          <ArrowLeft className="h-4 w-4" /> Back to History
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/history"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Evaluation History
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunOcrOnly}
            disabled={extractingOcr || retrying}
            className="btn-secondary"
          >
            <ListChecks className={`h-4 w-4 ${extractingOcr ? 'animate-pulse' : ''}`} />
            {extractingOcr ? 'Extracting OCR...' : 'Extract Text (OCR Only)'}
          </button>
          <button
            type="button"
            onClick={handleRerunEvaluation}
            disabled={retrying || extractingOcr || smartChecking}
            className="btn-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} />
            Re-run Rule Engine
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!submissionId) return;
              setSmartChecking(true);
              setError(null);
              try {
                const res = await backendApi.smartCheckSubmission(submissionId);
                setSmartResults(res.items || []);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Smart Check failed.');
              } finally {
                setSmartChecking(false);
              }
            }}
            disabled={smartChecking || retrying || extractingOcr}
            className="btn-primary"
          >
            <Sparkles className={`h-4 w-4 ${smartChecking ? 'animate-pulse' : ''}`} />
            {smartChecking ? 'Checking...' : 'Smart Check (Written Only)'}
          </button>
        </div>
      </div>

      {smartResults && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink-900">
              AI-Assisted Check — Written Answers Only ({smartResults.length})
            </h2>
            <span className="text-[11px] font-medium text-ink-500">
              Optional check · Official marks remain rule-based
            </span>
          </div>
          {smartResults.length === 0 ? (
            <div className="card p-4 text-sm text-ink-600">
              No written answers were detected in the extracted text.
            </div>
          ) : (
            smartResults.map((item, idx) => (
              <div
                key={`${item.label}-${idx}`}
                className={`rounded-xl border p-4 ${cardBorderByHighlight[item.highlight_color] || 'border-ink-200 bg-white'}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-ink-900 px-2 py-0.5 text-xs font-bold text-white">
                    {item.label}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                      item.highlight_color === 'green'
                        ? 'bg-emerald-100 text-emerald-800'
                        : item.highlight_color === 'yellow'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {item.highlight_color === 'green'
                      ? '🌟 5/5 · '
                      : item.highlight_color === 'yellow'
                        ? '👍 3/5 · '
                        : '💡 1/5 · '}
                    {item.status}
                  </span>
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-medium text-ink-600">
                    Source: {item.answer_source}
                  </span>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <div className="rounded-lg border border-ink-200 bg-white p-3">
                    <p className="text-[11px] font-bold uppercase text-ink-500">Student Answer</p>
                    <p className="mt-1 text-sm text-ink-900">{item.student_answer}</p>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                    <p className="text-[11px] font-bold uppercase text-emerald-800">
                      Correct Answer ({item.answer_source})
                    </p>
                    <p className="mt-1 text-sm text-emerald-950">{item.correct_answer}</p>
                  </div>
                </div>
                <p className="mt-2.5 text-xs text-ink-700">
                  <strong>Explanation:</strong> {item.explanation}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {/* Summary Header Card */}
      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-ink-100 px-2.5 py-0.5 text-xs font-semibold text-ink-800">
                {submission.subjects?.name || 'Subject'}
              </span>
              <SubmissionStatusBadge status={submission.status} />
            </div>
            <h1 className="mt-2 text-2xl font-bold text-ink-900">
              {submission.examinations?.title || 'Examination Result'}
            </h1>
            <p className="mt-1 text-xs text-ink-500">
              Submitted {new Date(submission.submitted_at).toLocaleString()}
              {submission.evaluation_engine_version
                ? ` · Engine ${submission.evaluation_engine_version}`
                : ''}
              {submission.average_ocr_confidence !== null
                ? ` · Avg OCR confidence ${Math.round(Number(submission.average_ocr_confidence) * 100)}%`
                : ''}
            </p>
          </div>

          <div className="flex items-center gap-6">
            <div className="text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                Total Score
              </p>
              <p className="text-3xl font-bold text-ink-900">
                {submission.total_marks_awarded ?? '—'}{' '}
                <span className="text-lg font-normal text-ink-500">
                  / {submission.total_max_marks ?? '—'}
                </span>
              </p>
            </div>
            <div className="h-12 w-px bg-ink-200" />
            <div className="text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                Percentage
              </p>
              <p
                className={`text-3xl font-bold ${
                  (submission.percentage ?? 0) >= 70
                    ? 'text-emerald-600'
                    : (submission.percentage ?? 0) >= 40
                      ? 'text-amber-600'
                      : 'text-red-600'
                }`}
              >
                {submission.percentage !== null ? `${submission.percentage}%` : '—'}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            Evaluated deterministically using verified textbook rules and rubrics. No LLM was used
            to decide marks.
          </span>
        </div>

        {submission.error_message && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <strong>Last Evaluation Error:</strong> {submission.error_message}
          </div>
        )}
      </div>

      {ocrMessage && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          {ocrMessage}
        </div>
      )}

      {submission.combined_ocr_text && (
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink-900">
              Extracted OCR Text (Verification)
            </h2>
            {submission.average_ocr_confidence !== null && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  Number(submission.average_ocr_confidence) < 0.65
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                Avg Confidence: {Math.round(Number(submission.average_ocr_confidence) * 100)}%
              </span>
            )}
          </div>
          {submission.has_flagged_answers && submission.total_marks_awarded === null && (
            <p className="mt-2 text-xs font-medium text-amber-800">
              Some words or pages had low OCR confidence and are flagged for manual verification.
            </p>
          )}
          <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-ink-200 bg-ink-50 p-3 font-mono text-xs text-ink-800">
            {submission.combined_ocr_text}
          </pre>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-ink-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-emerald-500" /> Green: Correct answer
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-amber-400" /> Yellow: Uncertain / partial / flagged
          for manual review
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-red-500" /> Red: Incorrect / missing answer
        </span>
      </div>

      {/* Per-Question Breakdown */}
      <div className="space-y-5">
        {results.length === 0 ? (
          <div className="card p-8 text-center text-sm text-ink-500">
            No per-question evaluation records exist yet for this submission.
          </div>
        ) : (
          results.map((r) => {
            const indicator = getFriendlyAccuracyIndicator(
              Number(r.marks_awarded ?? 0),
              Number(r.max_marks ?? 0),
              r.highlight_color
            );
            return (
            <article
              key={r.id}
              className={`rounded-2xl border-2 p-5 shadow-sm ${
                cardBorderByHighlight[r.highlight_color]
              }`}
            >
              {/* Question Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink-200/70 pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-ink-900 px-2.5 py-0.5 text-xs font-bold text-white">
                      Q{r.question_number}
                    </span>
                    <HighlightBadge color={r.highlight_color} status={r.status} />
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${indicator.className}`}
                    >
                      <span aria-hidden="true">{indicator.emoji}</span>
                      <span className="font-bold">{indicator.rating}</span>
                      <span>· {indicator.label}</span>
                    </span>
                    {r.ocr_confidence !== null && (
                      <span className="text-xs text-ink-600">
                        OCR Confidence: {Math.round(Number(r.ocr_confidence) * 100)}%
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-ink-900">
                    {r.exam_questions?.question_text || `Question ${r.question_number}`}
                  </h2>
                  {(r.chapter_reference || r.textbook_page_reference) && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-600">
                      <BookOpen className="h-3.5 w-3.5" />
                      {[r.chapter_reference, r.textbook_page_reference].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                <div className="text-right">
                  <p className="text-2xl font-bold text-ink-900">
                    {r.marks_awarded}
                    <span className="text-sm font-normal text-ink-500"> / {r.max_marks}</span>
                  </p>
                  {r.deductions_total > 0 && (
                    <p className="text-xs font-medium text-red-700">
                      Deductions: -{r.deductions_total}
                    </p>
                  )}
                </div>
              </div>

              {/* Manual Review Flag Banner */}
              {r.flagged_for_review && r.flag_reasons?.length > 0 && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-100/80 p-3 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-semibold">Flagged for Manual Review</p>
                    <ul className="mt-1 list-inside list-disc space-y-0.5">
                      {r.flag_reasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {/* Student Answer vs Textbook Answer */}
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-ink-200 bg-white p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                    Student Answer (OCR Extracted)
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-900">
                    {r.extracted_answer || '(No text extracted for this question number)'}
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-white p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Textbook-Based Correct Answer
                  </p>
                  <p className="mt-2 whitespace-pre-wrap font-serif text-sm leading-relaxed text-ink-900">
                    {r.textbook_reference_answer}
                  </p>
                </div>
              </div>

              {/* Concept Breakdown */}
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <div className="rounded-lg border border-emerald-200 bg-white/90 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Matched Concepts
                  </p>
                  {r.matched_concepts?.length ? (
                    <ul className="mt-2 space-y-1.5 text-xs text-ink-700">
                      {r.matched_concepts.map((c, idx) => (
                        <li key={idx} className="rounded bg-emerald-50 p-1.5">
                          <span className="font-semibold">{c.concept_label}</span> ({c.marks_awarded}/
                          {c.marks_allocated})
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-ink-400">None matched</p>
                  )}
                </div>

                <div className="rounded-lg border border-amber-200 bg-white/90 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5" /> Missing Concepts
                  </p>
                  {r.missing_concepts?.length ? (
                    <ul className="mt-2 space-y-1.5 text-xs text-ink-700">
                      {r.missing_concepts.map((c, idx) => (
                        <li key={idx} className="rounded bg-amber-50 p-1.5">
                          <span className="font-semibold">{c.concept_label}</span>
                          {c.missing_keywords?.length ? (
                            <span className="block text-[11px] text-amber-800">
                              Missing: {c.missing_keywords.join(', ')}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-ink-400">None missing</p>
                  )}
                </div>

                <div className="rounded-lg border border-red-200 bg-white/90 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-red-800">
                    <XCircle className="h-3.5 w-3.5" /> Incorrect Concepts
                  </p>
                  {r.incorrect_concepts?.length ? (
                    <ul className="mt-2 space-y-1.5 text-xs text-ink-700">
                      {r.incorrect_concepts.map((c, idx) => (
                        <li key={idx} className="rounded bg-red-50 p-1.5">
                          <span className="font-semibold">{c.concept_label}</span>
                          <span className="block text-[11px] text-red-700">{c.reason}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-ink-400">No misconceptions flagged</p>
                  )}
                </div>
              </div>

              {/* Manual Review Override Info */}
              {r.manual_override_marks !== null && (
                <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950">
                  <strong>Manual Examiner Override:</strong> {r.manual_override_marks} /{' '}
                  {r.max_marks} marks
                  {r.manual_override_notes ? ` — ${r.manual_override_notes}` : ''}
                </div>
              )}

              {/* Deterministic Rule Audit Trace */}
              {r.rule_trace?.length > 0 && (
                <details className="mt-4 rounded-lg border border-ink-200 bg-white p-3">
                  <summary className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-700">
                    <ListChecks className="h-4 w-4" /> View Deterministic Rule Audit Trace (
                    {r.rule_trace.length} steps)
                  </summary>
                  <div className="mt-2 space-y-1.5 border-t border-ink-100 pt-2 font-mono text-[11px] text-ink-700">
                    {r.rule_trace.map((t, idx) => (
                      <div key={idx} className="flex flex-wrap justify-between gap-2">
                        <span>
                          <strong>[{t.step}]</strong> {t.rule} — {t.detail}
                        </span>
                        <span className="shrink-0 font-semibold">
                          {t.delta >= 0 ? `+${t.delta}` : t.delta} (total {t.running_total})
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </article>
            );
          })
        )}
      </div>
    </div>
  );
};
