import React, { useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { backendApi } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import type { Chapter, ExamQuestion, Examination, RubricConcept } from '../../types';

function parseSynonyms(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const [key, rhs] = line.split(':');
      if (!key || !rhs) return;
      const syns = rhs
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (syns.length > 0) out[key.trim()] = syns;
    });
  return out;
}

function formatSynonyms(obj: Record<string, string[]> | undefined): string {
  if (!obj) return '';
  return Object.entries(obj)
    .map(([k, vals]) => `${k}: ${vals.join(', ')}`)
    .join('\n');
}

export const AdminRubricsPage: React.FC = () => {
  const { user, configured } = useAuth();
  const [exams, setExams] = useState<Examination[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);

  // New / Edit Question Form
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qNumber, setQNumber] = useState('1');
  const [qText, setQText] = useState('');
  const [refAnswer, setRefAnswer] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [pageStart, setPageStart] = useState('');
  const [pageEnd, setPageEnd] = useState('');
  const [maxMarks, setMaxMarks] = useState('5');
  const [fuzzyThreshold, setFuzzyThreshold] = useState('0.84');
  const [minOcrConf, setMinOcrConf] = useState('0.65');
  const [allowPartial, setAllowPartial] = useState(true);
  const [partialRatio, setPartialRatio] = useState('0.5');

  // Add Concept Form
  const [activeConceptQId, setActiveConceptQId] = useState<string | null>(null);
  const [cLabel, setCLabel] = useState('');
  const [cKeywords, setCKeywords] = useState('');
  const [cSynonyms, setCSynonyms] = useState('');
  const [cIncorrect, setCIncorrect] = useState('');
  const [cMarks, setCMarks] = useState('2');
  const [cMissingDed, setCMissingDed] = useState('0');
  const [cIncorrectDed, setCIncorrectDed] = useState('0');
  const [cMatchMode, setCMatchMode] = useState<'any' | 'all' | 'threshold'>('all');
  const [cMinMatches, setCMinMatches] = useState('1');
  const [cMandatory, setCMandatory] = useState(false);

  // Engine Dry-Run Tester
  const [dryRunText, setDryRunText] = useState('');
  const [dryRunConf, setDryRunConf] = useState('0.90');
  const [dryRunOutput, setDryRunOutput] = useState<string | null>(null);
  const [dryRunning, setDryRunning] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase
      .from('examinations')
      .select('*, subjects(name, code)')
      .order('created_at', { ascending: false })
      .then(({ data }) => setExams((data as Examination[]) || []));
    supabase
      .from('chapters')
      .select('*')
      .order('chapter_number')
      .then(({ data }) => setChapters((data as Chapter[]) || []));
  }, []);

  const loadQuestions = async (examId: string) => {
    if (!supabase || !examId) {
      setQuestions([]);
      return;
    }
    const { data } = await supabase
      .from('exam_questions')
      .select('*, chapters(chapter_number, title), rubric_concepts(*)')
      .eq('examination_id', examId)
      .order('question_number');
    setQuestions((data as ExamQuestion[]) || []);
  };

  useEffect(() => {
    loadQuestions(selectedExamId);
  }, [selectedExamId]);

  const selectedExam = exams.find((e) => e.id === selectedExamId);
  const examChapters = chapters.filter((c) => c.subject_id === selectedExam?.subject_id);

  const resetQuestionForm = () => {
    setEditingQuestionId(null);
    setQNumber(String(questions.length + 1));
    setQText('');
    setRefAnswer('');
    setExcerpt('');
    setChapterId('');
    setPageStart('');
    setPageEnd('');
    setMaxMarks('5');
    setFuzzyThreshold('0.84');
    setMinOcrConf('0.65');
    setAllowPartial(true);
    setPartialRatio('0.5');
  };

  const handleEditQuestion = (q: ExamQuestion) => {
    setEditingQuestionId(q.id);
    setQNumber(q.question_number);
    setQText(q.question_text);
    setRefAnswer(q.reference_answer);
    setExcerpt(q.textbook_excerpt || '');
    setChapterId(q.chapter_id || '');
    setPageStart(q.textbook_page_start ? String(q.textbook_page_start) : '');
    setPageEnd(q.textbook_page_end ? String(q.textbook_page_end) : '');
    setMaxMarks(String(q.max_marks));
    setFuzzyThreshold(String(q.marking_rules?.fuzzy_threshold ?? 0.84));
    setMinOcrConf(String(q.marking_rules?.min_ocr_confidence_threshold ?? 0.65));
    setAllowPartial(q.marking_rules?.allow_partial_marks ?? true);
    setPartialRatio(String(q.marking_rules?.partial_match_ratio ?? 0.5));
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !selectedExam) return;
    setError(null);
    setMsg(null);
    const payload = {
      examination_id: selectedExam.id,
      subject_id: selectedExam.subject_id,
      chapter_id: chapterId || null,
      question_number: qNumber.trim(),
      question_text: qText.trim(),
      reference_answer: refAnswer.trim(),
      textbook_excerpt: excerpt.trim() || null,
      textbook_page_start: pageStart ? Number(pageStart) : null,
      textbook_page_end: pageEnd ? Number(pageEnd) : null,
      max_marks: Number(maxMarks) || 1,
      marking_rules: {
        fuzzy_threshold: Number(fuzzyThreshold) || 0.84,
        min_ocr_confidence_threshold: Number(minOcrConf) || 0.65,
        allow_partial_marks: allowPartial,
        partial_match_ratio: Number(partialRatio) || 0.5,
        require_exact_order: false,
        case_sensitive: false,
        max_negative_deduction: 0,
        minimum_score_floor: 0,
        min_word_count: 3,
        ambiguity_margin: 0.15,
      },
      is_verified: false,
      created_by: user?.id ?? null,
    };

    const { error: err } = editingQuestionId
      ? await supabase.from('exam_questions').update(payload).eq('id', editingQuestionId)
      : await supabase.from('exam_questions').insert(payload);

    if (err) {
      setError(err.message);
      return;
    }
    setMsg(editingQuestionId ? 'Question updated (marked pending re-verification).' : 'Question saved.');
    resetQuestionForm();
    await loadQuestions(selectedExamId);
  };

  const handleVerifyToggle = async (q: ExamQuestion) => {
    if (!supabase) return;
    const next = !q.is_verified;
    await supabase
      .from('exam_questions')
      .update({
        is_verified: next,
        verified_by: next ? user?.id ?? null : null,
        verified_at: next ? new Date().toISOString() : null,
      })
      .eq('id', q.id);
    await loadQuestions(selectedExamId);
  };

  const handleAddConcept = async (e: React.FormEvent, qId: string) => {
    e.preventDefault();
    if (!supabase || !cLabel.trim()) return;
    setError(null);
    const { error: err } = await supabase.from('rubric_concepts').insert({
      question_id: qId,
      concept_label: cLabel.trim(),
      expected_keywords: cKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      accepted_synonyms: parseSynonyms(cSynonyms),
      incorrect_indicators: cIncorrect
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      marks_allocated: Number(cMarks) || 0,
      missing_deduction: Number(cMissingDed) || 0,
      incorrect_deduction: Number(cIncorrectDed) || 0,
      match_mode: cMatchMode,
      min_keyword_matches: Number(cMinMatches) || 1,
      is_mandatory: cMandatory,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setCLabel('');
    setCKeywords('');
    setCSynonyms('');
    setCIncorrect('');
    setCMarks('1');
    setCMissingDed('0');
    setCIncorrectDed('0');
    setActiveConceptQId(null);
    await loadQuestions(selectedExamId);
  };

  const handleDeleteConcept = async (conceptId: string) => {
    if (!supabase) return;
    await supabase.from('rubric_concepts').delete().eq('id', conceptId);
    await loadQuestions(selectedExamId);
  };

  const handleDryRun = async () => {
    if (questions.length === 0 || !dryRunText.trim()) return;
    setDryRunning(true);
    setError(null);
    setDryRunOutput(null);
    try {
      const rubrics = questions.map((q) => ({
        question_id: q.id,
        question_number: q.question_number,
        question_text: q.question_text,
        reference_answer: q.reference_answer,
        chapter_reference: q.chapters
          ? `Chapter ${q.chapters.chapter_number}: ${q.chapters.title}`
          : null,
        textbook_page_reference: q.textbook_page_start
          ? q.textbook_page_end && q.textbook_page_end !== q.textbook_page_start
            ? `pp. ${q.textbook_page_start}-${q.textbook_page_end}`
            : `p. ${q.textbook_page_start}`
          : null,
        max_marks: Number(q.max_marks),
        marking_rules: q.marking_rules,
        concepts: (q.rubric_concepts || []).map((c: RubricConcept) => ({
          id: c.id,
          concept_label: c.concept_label,
          expected_keywords: c.expected_keywords || [],
          accepted_synonyms: c.accepted_synonyms || {},
          incorrect_indicators: c.incorrect_indicators || [],
          marks_allocated: Number(c.marks_allocated),
          missing_deduction: Number(c.missing_deduction),
          incorrect_deduction: Number(c.incorrect_deduction),
          is_mandatory: c.is_mandatory,
          match_mode: c.match_mode,
          min_keyword_matches: c.min_keyword_matches,
          order_index: c.order_index,
        })),
      }));

      const res = await backendApi.testEvaluateEngine({
        ocr_text: dryRunText,
        average_ocr_confidence: Number(dryRunConf) || 0.9,
        rubrics,
      });
      setDryRunOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dry-run evaluation failed.');
    } finally {
      setDryRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="card p-4">
        <label className="label-text">Select Examination</label>
        <select
          value={selectedExamId}
          onChange={(e) => setSelectedExamId(e.target.value)}
          className="input-field max-w-md"
          disabled={!configured}
        >
          <option value="">Choose an examination to configure rubrics...</option>
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.subjects?.name ? `[${ex.subjects.name}] ` : ''}
              {ex.title} ({ex.total_marks} marks)
            </option>
          ))}
        </select>
      </div>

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

      {selectedExamId && (
        <>
          {/* Add / Edit Question & Reference Answer */}
          <form onSubmit={handleSaveQuestion} className="card space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink-900">
                {editingQuestionId ? 'Edit Question & Reference Answer' : 'Add Question & Reference Answer'}
              </h2>
              {editingQuestionId && (
                <button type="button" onClick={resetQuestionForm} className="btn-secondary text-xs">
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div>
                <label className="label-text">Question No.</label>
                <input
                  required
                  value={qNumber}
                  onChange={(e) => setQNumber(e.target.value)}
                  placeholder="1 or 2(a)"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Max Marks</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  required
                  value={maxMarks}
                  onChange={(e) => setMaxMarks(e.target.value)}
                  className="input-field"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label-text">Textbook Chapter</label>
                <select
                  value={chapterId}
                  onChange={(e) => setChapterId(e.target.value)}
                  className="input-field"
                >
                  <option value="">Optional chapter link...</option>
                  {examChapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      Ch {c.chapter_number}: {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text">Page Start</label>
                <input
                  type="number"
                  value={pageStart}
                  onChange={(e) => setPageStart(e.target.value)}
                  placeholder="e.g., 12"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Page End</label>
                <input
                  type="number"
                  value={pageEnd}
                  onChange={(e) => setPageEnd(e.target.value)}
                  placeholder="e.g., 13"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Fuzzy Threshold</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.5"
                  max="1"
                  value={fuzzyThreshold}
                  onChange={(e) => setFuzzyThreshold(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Min OCR Conf.</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={minOcrConf}
                  onChange={(e) => setMinOcrConf(e.target.value)}
                  className="input-field"
                />
              </div>
            </div>

            <div>
              <label className="label-text">Question Text</label>
              <input
                required
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                placeholder="Enter exact examination question..."
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Textbook Reference Answer</label>
              <textarea
                required
                rows={3}
                value={refAnswer}
                onChange={(e) => setRefAnswer(e.target.value)}
                placeholder="Enter the verified textbook-based model answer..."
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Textbook Excerpt (optional)</label>
              <textarea
                rows={2}
                value={excerpt}
                onChange={(e) => setExcerpt(e.target.value)}
                placeholder="Direct quote from extracted PDF page..."
                className="input-field"
              />
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs text-ink-700">
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={allowPartial}
                  onChange={(e) => setAllowPartial(e.target.checked)}
                />
                Allow partial concept marks
              </label>
              <label className="inline-flex items-center gap-2 font-medium">
                Partial ratio:
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={partialRatio}
                  onChange={(e) => setPartialRatio(e.target.value)}
                  className="input-field w-20 py-1 text-xs"
                />
              </label>
            </div>

            <button type="submit" className="btn-primary">
              <Save className="h-4 w-4" />
              {editingQuestionId ? 'Update Question' : 'Save Question'}
            </button>
          </form>

          {/* Configured Questions & Concept Rubrics */}
          <div className="space-y-4">
            {questions.map((q) => {
              const allocatedSum = (q.rubric_concepts || []).reduce(
                (acc, c) => acc + Number(c.marks_allocated || 0),
                0
              );
              return (
                <div key={q.id} className="card space-y-4 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-ink-900 px-2 py-0.5 text-xs font-bold text-white">
                          Q{q.question_number}
                        </span>
                        <span className="text-xs font-semibold text-ink-700">
                          Max: {q.max_marks} marks (Concepts allocated: {allocatedSum.toFixed(1)})
                        </span>
                        {q.is_verified ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                            <ShieldCheck className="h-3.5 w-3.5" /> Verified
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                            Unverified
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-ink-900">
                        {q.question_text}
                      </p>
                      <p className="mt-1 font-serif text-xs text-ink-600">
                        Ref: {q.reference_answer}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleEditQuestion(q)}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifyToggle(q)}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {q.is_verified ? 'Unverify' : 'Verify Rubric'}
                      </button>
                    </div>
                  </div>

                  {/* Concepts list */}
                  <div className="space-y-2">
                    {(q.rubric_concepts || []).map((c) => (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-ink-200 bg-ink-50 p-3 text-xs"
                      >
                        <div className="space-y-1">
                          <p className="font-semibold text-ink-900">
                            {c.concept_label}{' '}
                            <span className="text-emerald-700">({c.marks_allocated} marks)</span>
                            {c.is_mandatory && (
                              <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                MANDATORY
                              </span>
                            )}
                          </p>
                          <p className="text-ink-600">
                            <strong>Keywords ({c.match_mode}):</strong>{' '}
                            {c.expected_keywords.join(', ') || '—'}
                          </p>
                          {Object.keys(c.accepted_synonyms || {}).length > 0 && (
                            <p className="text-ink-600">
                              <strong>Synonyms:</strong> {formatSynonyms(c.accepted_synonyms)}
                            </p>
                          )}
                          {(c.missing_deduction > 0 || c.incorrect_deduction > 0) && (
                            <p className="text-red-700">
                              Deductions — Missing: -{c.missing_deduction}, Incorrect: -
                              {c.incorrect_deduction}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteConcept(c.id)}
                          className="rounded p-1 text-red-600 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {activeConceptQId === q.id ? (
                    <form
                      onSubmit={(e) => handleAddConcept(e, q.id)}
                      className="space-y-3 rounded-xl border border-ink-300 bg-ink-50 p-4"
                    >
                      <p className="text-xs font-semibold text-ink-900">Add Marking Concept Rule</p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <input
                          required
                          placeholder="Concept label"
                          value={cLabel}
                          onChange={(e) => setCLabel(e.target.value)}
                          className="input-field text-xs sm:col-span-2"
                        />
                        <input
                          type="number"
                          step="0.25"
                          min="0"
                          required
                          placeholder="Marks"
                          value={cMarks}
                          onChange={(e) => setCMarks(e.target.value)}
                          className="input-field text-xs"
                        />
                        <input
                          required
                          placeholder="Expected keywords (comma-separated)"
                          value={cKeywords}
                          onChange={(e) => setCKeywords(e.target.value)}
                          className="input-field text-xs sm:col-span-2"
                        />
                        <select
                          value={cMatchMode}
                          onChange={(e) =>
                            setCMatchMode(e.target.value as 'any' | 'all' | 'threshold')
                          }
                          className="input-field text-xs"
                        >
                          <option value="all">Match ALL keywords</option>
                          <option value="any">Match ANY keyword</option>
                          <option value="threshold">Threshold count</option>
                        </select>
                      </div>
                      <textarea
                        rows={2}
                        placeholder={'Accepted synonyms (one per line):\nsunlight: solar energy, light energy\nchlorophyll: green pigment'}
                        value={cSynonyms}
                        onChange={(e) => setCSynonyms(e.target.value)}
                        className="input-field text-xs font-mono"
                      />
                      <input
                        placeholder="Incorrect / misconception phrases (comma-separated)"
                        value={cIncorrect}
                        onChange={(e) => setCIncorrect(e.target.value)}
                        className="input-field text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <label className="inline-flex items-center gap-1.5">
                          Missing deduction:
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            value={cMissingDed}
                            onChange={(e) => setCMissingDed(e.target.value)}
                            className="input-field w-16 py-1 text-xs"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1.5">
                          Incorrect deduction:
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            value={cIncorrectDed}
                            onChange={(e) => setCIncorrectDed(e.target.value)}
                            className="input-field w-16 py-1 text-xs"
                          />
                        </label>
                        {cMatchMode === 'threshold' && (
                          <label className="inline-flex items-center gap-1.5">
                            Min matches:
                            <input
                              type="number"
                              min="1"
                              value={cMinMatches}
                              onChange={(e) => setCMinMatches(e.target.value)}
                              className="input-field w-16 py-1 text-xs"
                            />
                          </label>
                        )}
                        <label className="inline-flex items-center gap-1.5 font-medium">
                          <input
                            type="checkbox"
                            checked={cMandatory}
                            onChange={(e) => setCMandatory(e.target.checked)}
                          />
                          Mandatory concept
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <button type="submit" className="btn-primary text-xs">
                          Save Concept Rule
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveConceptQId(null)}
                          className="btn-secondary text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveConceptQId(q.id)}
                      className="btn-secondary px-3 py-1.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Concept Rule
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Standalone Engine Dry-Run Tester */}
          {questions.length > 0 && (
            <div className="card space-y-3 p-5">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-5 w-5 text-ink-700" />
                <h2 className="text-base font-semibold text-ink-900">
                  Test Deterministic Rule Engine (Dry Run)
                </h2>
              </div>
              <p className="text-xs text-ink-500">
                Paste a sample student answer sheet below to verify your rubric rules against the
                Python engine without creating any database submission.
              </p>
              <textarea
                rows={4}
                value={dryRunText}
                onChange={(e) => setDryRunText(e.target.value)}
                placeholder="Q1. Write your sample student answer here..."
                className="input-field font-mono text-xs"
              />
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-ink-700">
                  Simulated OCR Confidence (0–1):
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={dryRunConf}
                    onChange={(e) => setDryRunConf(e.target.value)}
                    className="input-field w-20 py-1 text-xs"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleDryRun}
                  disabled={dryRunning || !dryRunText.trim()}
                  className="btn-primary text-xs"
                >
                  {dryRunning ? 'Running Engine...' : 'Run Deterministic Test'}
                </button>
              </div>
              {dryRunOutput && (
                <pre className="max-h-96 overflow-auto rounded-xl bg-ink-950 p-4 text-[11px] text-emerald-300">
                  {dryRunOutput}
                </pre>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
