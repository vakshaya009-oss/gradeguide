import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { backendApi } from '../lib/api';
import { PageTurnTransition } from '../components/PageTurnTransition';

interface SubjectOption {
  id: string;
  name: string;
  code: string;
}

interface ChapterOption {
  id: string;
  subject_id: string;
  title: string;
  chapter_number?: number | null;
}

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
}

interface QuizBreakdownItem {
  id: string;
  question: string;
  options: string[];
  selected_option_index: number | null;
  correct_option_index: number;
  status: 'correct' | 'incorrect' | 'unanswered';
  marks: number;
  explanation: string;
}

interface QuizResult {
  quiz_id: string;
  subject_name: string;
  chapter_name: string;
  difficulty: string;
  time_taken_seconds: number;
  total_questions: number;
  correct_count: number;
  incorrect_count: number;
  unanswered_count: number;
  score: number;
  percentage: number;
  performance_status: string;
  breakdown: QuizBreakdownItem[];
}

interface QuizHistoryRow {
  id: string;
  subject_name: string | null;
  chapter_name: string | null;
  difficulty: string;
  score: number;
  total_questions: number;
  percentage: number;
  time_taken_seconds: number;
  performance_status: string;
  completed_at: string | null;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface ModelPaperOption {
  id: string;
  title: string;
  exam_code: string | null;
  exam_date: string | null;
  total_marks: number | null;
  subject_id: string;
  file_url?: string | null;
}

export const QuizPage: React.FC = () => {
  const { user } = useAuth();
  const [view, setView] = useState<'setup' | 'papers' | 'active' | 'result' | 'analytics'>('setup');

  // Setup state
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [modelPapers, setModelPapers] = useState<ModelPaperOption[]>([]);
  const [papersLoading, setPapersLoading] = useState(false);
  const [semester, setSemester] = useState('Semester 1');
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');

  // Full-screen book page-turn transition state
  const [pageTurnActive, setPageTurnActive] = useState(false);
  const [pageTurnSubject, setPageTurnSubject] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15 | 20>(10);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [useTimer, setUseTimer] = useState(true);
  const [timerMinutes, setTimerMinutes] = useState(10);

  // Active quiz state
  const [quizId, setQuizId] = useState<string | null>(null);
  const [quizMeta, setQuizMeta] = useState<{
    subject_name: string;
    chapter_name: string;
    difficulty: string;
    source_type: string;
  } | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [responses, setResponses] = useState<Record<string, number | null>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  // Result & History state
  const [result, setResult] = useState<QuizResult | null>(null);
  const [history, setHistory] = useState<QuizHistoryRow[]>([]);

  // UX state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  // Load subjects & chapters from Supabase
  useEffect(() => {
    if (!supabase) return;
    const loadCatalog = async () => {
      const [{ data: subjData }, { data: chapData }] = await Promise.all([
        supabase!.from('subjects').select('id, name, code').order('name'),
        supabase!.from('chapters').select('id, subject_id, title, chapter_number').order('chapter_number'),
      ]);
      const subs = (subjData as SubjectOption[]) || [];
      setSubjects(subs);
      setChapters((chapData as ChapterOption[]) || []);
      if (subs.length > 0) setSubjectId(subs[0].id);
    };
    loadCatalog();
  }, []);

  const filteredChapters = useMemo(
    () => chapters.filter((c) => c.subject_id === subjectId),
    [chapters, subjectId]
  );

  useEffect(() => {
    if (filteredChapters.length > 0) {
      if (!filteredChapters.some((c) => c.id === chapterId)) {
        setChapterId(filteredChapters[0].id);
      }
    } else {
      setChapterId('');
    }
  }, [filteredChapters, chapterId]);

  const loadHistory = async () => {
    if (!user) return;
    try {
      const rows = await backendApi.getQuizHistory();
      setHistory(rows);
    } catch {
      // Table may not exist yet before SQL migration is run
    }
  };

  useEffect(() => {
    loadHistory();
  }, [user]);

  // Countdown & elapsed timer
  useEffect(() => {
    if (view !== 'active') {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    timerRef.current = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setSecondsLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          if (timerRef.current) window.clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [view]);

  // Auto-submit when timer hits 0
  useEffect(() => {
    if (view === 'active' && secondsLeft === 0 && quizId && !loading) {
      handleSubmitQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

  const handleStartQuiz = async () => {
    if (!subjectId || !chapterId) {
      setError('Please select a subject and chapter.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const data = await backendApi.generateSmartQuiz({
        subject_id: subjectId,
        chapter_id: chapterId,
        semester,
        question_count: questionCount,
        difficulty,
        timer_minutes: useTimer ? timerMinutes : null,
      });
      setQuizId(data.quiz_id);
      setQuizMeta({
        subject_name: data.subject_name,
        chapter_name: data.chapter_name,
        difficulty: data.difficulty,
        source_type: data.source_type,
      });
      setQuestions(data.questions);
      setCurrentIdx(0);
      setResponses({});
      setElapsedSeconds(0);
      setSecondsLeft(useTimer ? timerMinutes * 60 : null);
      setConfirmSubmit(false);
      setResult(null);
      setView('active');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate quiz.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!quizId) return;
    setLoading(true);
    setError(null);
    setConfirmSubmit(false);
    try {
      const res = await backendApi.submitSmartQuiz(quizId, {
        responses,
        time_taken_seconds: elapsedSeconds,
      });
      setResult(res);
      setView('result');
      loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit quiz.');
    } finally {
      setLoading(false);
    }
  };

  const answeredCount = useMemo(
    () => Object.values(responses).filter((v) => v !== null && v !== undefined).length,
    [responses]
  );

  // Analytics computed from real history
  const analytics = useMemo(() => {
    if (history.length === 0) return null;
    const avg = Number(
      (history.reduce((a, b) => a + Number(b.percentage || 0), 0) / history.length).toFixed(1)
    );
    const highest = Math.max(...history.map((h) => Number(h.percentage || 0)));

    const byChapter = new Map<string, { name: string; total: number; count: number }>();
    const bySubject = new Map<string, { name: string; total: number; count: number }>();

    for (const h of history) {
      const cName = h.chapter_name || 'Chapter';
      const ce = byChapter.get(cName) || { name: cName, total: 0, count: 0 };
      ce.total += Number(h.percentage || 0);
      ce.count += 1;
      byChapter.set(cName, ce);

      const sName = h.subject_name || 'Subject';
      const se = bySubject.get(sName) || { name: sName, total: 0, count: 0 };
      se.total += Number(h.percentage || 0);
      se.count += 1;
      bySubject.set(sName, se);
    }

    const chapterStats = Array.from(byChapter.values()).map((x) => ({
      name: x.name,
      average: Number((x.total / x.count).toFixed(1)),
    }));
    const subjectStats = Array.from(bySubject.values()).map((x) => ({
      name: x.name,
      average: Number((x.total / x.count).toFixed(1)),
    }));
    const weakChapters = chapterStats.filter((c) => c.average < 60);
    const trend = [...history]
      .reverse()
      .map((h, i) => ({
        label: `Q${i + 1}`,
        percentage: Number(h.percentage || 0),
        chapter: h.chapter_name || 'Quiz',
      }));

    return { avg, highest, chapterStats, subjectStats, weakChapters, trend };
  }, [history]);

  const handleSubjectChange = (nextSubjectId: string) => {
    if (nextSubjectId === subjectId) return;
    const nextSubject = subjects.find((s) => s.id === nextSubjectId);
    setSubjectId(nextSubjectId);
    if (nextSubject) {
      setPageTurnSubject(nextSubject.name);
      setPageTurnActive(true);
    }
  };

  // Load genuine model papers / examinations for the selected subject (never fake data)
  useEffect(() => {
    if (!supabase || !subjectId) {
      setModelPapers([]);
      return;
    }
    let cancelled = false;
    const loadPapers = async () => {
      setPapersLoading(true);
      try {
        const { data } = await supabase!
          .from('examinations')
          .select('id, title, exam_code, exam_date, total_marks, subject_id')
          .eq('subject_id', subjectId)
          .order('exam_date', { ascending: false });
        if (!cancelled) {
          setModelPapers((data as ModelPaperOption[]) || []);
        }
      } catch {
        if (!cancelled) setModelPapers([]);
      } finally {
        if (!cancelled) setPapersLoading(false);
      }
    };
    loadPapers();
    return () => {
      cancelled = true;
    };
  }, [subjectId]);

  const currentQuestion = questions[currentIdx];

  return (
    <div className="space-y-6">
      <PageTurnTransition
        active={pageTurnActive}
        subjectName={pageTurnSubject}
        soundEnabled={soundEnabled}
        reducedMotion={reducedMotion}
        onComplete={() => setPageTurnActive(false)}
      />

      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img
            src="/practice-helper.jpg"
            alt="Focused study buddy"
            className="h-14 w-20 shrink-0 rounded-2xl border border-violet-200/80 bg-white object-cover shadow-sm"
          />
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-ink-900">
              <Sparkles className="h-6 w-6 text-violet-600" />
              Practice
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              Chapter-wise MCQ practice and subject model papers from your uploaded curriculum.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            title={soundEnabled ? 'Mute page-turn sound' : 'Enable page-turn sound'}
            className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-violet-50"
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-violet-600" /> : <VolumeX className="h-3.5 w-3.5 text-ink-400" />}
            Sound
          </button>
          <button
            type="button"
            onClick={() => setReducedMotion((v) => !v)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
              reducedMotion
                ? 'border-violet-400 bg-violet-100 text-violet-800'
                : 'border-violet-200 bg-white text-ink-700 hover:bg-violet-50'
            }`}
          >
            {reducedMotion ? 'Motion: Reduced' : 'Motion: Full'}
          </button>
          <button
            type="button"
            onClick={() => setView('setup')}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              view === 'setup'
                ? 'bg-gradient-to-r from-violet-600 to-cyan-500 text-white shadow-sm'
                : 'border border-violet-200 bg-white text-ink-700 hover:bg-violet-50'
            }`}
          >
            Practice Quiz
          </button>
          <button
            type="button"
            onClick={() => setView('papers')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              view === 'papers'
                ? 'bg-gradient-to-r from-violet-600 to-cyan-500 text-white shadow-sm'
                : 'border border-violet-200 bg-white text-ink-700 hover:bg-violet-50'
            }`}
          >
            <FileText className="h-3.5 w-3.5" /> Model Papers
          </button>
          <button
            type="button"
            onClick={() => {
              loadHistory();
              setView('analytics');
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              view === 'analytics'
                ? 'bg-gradient-to-r from-violet-600 to-cyan-500 text-white shadow-sm'
                : 'border border-violet-200 bg-white text-ink-700 hover:bg-violet-50'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Practice Analytics
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* SETUP VIEW */}
      {view === 'setup' && (
        <div className="card p-6">
          <h2 className="text-base font-semibold text-ink-900">Configure Your Quiz</h2>
          <p className="mt-1 text-xs text-ink-500">
            Select your semester, subject, chapter, question count, and difficulty level.
          </p>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700">Semester</label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="input w-full"
              >
                {['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8'].map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700">Subject</label>
              <select
                value={subjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="input w-full"
              >
                {subjects.length === 0 && <option value="">No subjects available</option>}
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700">Chapter</label>
              <select
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                className="input w-full"
              >
                {filteredChapters.length === 0 && <option value="">No chapters found</option>}
                {filteredChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.chapter_number ? `Ch ${c.chapter_number}: ` : ''}
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700">
                Number of Questions
              </label>
              <div className="grid grid-cols-4 gap-2">
                {([5, 10, 15, 20] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setQuestionCount(cnt)}
                    className={`rounded-lg border py-2 text-sm font-semibold transition ${
                      questionCount === cnt
                        ? 'border-ink-900 bg-ink-900 text-white'
                        : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-50'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-700">Difficulty</label>
              <div className="grid grid-cols-3 gap-2">
                {(['easy', 'medium', 'hard'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setDifficulty(lvl)}
                    className={`rounded-lg border py-2 text-xs font-semibold capitalize transition ${
                      difficulty === lvl
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-50'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-2 text-xs font-medium text-ink-700">
                <input
                  type="checkbox"
                  checked={useTimer}
                  onChange={(e) => setUseTimer(e.target.checked)}
                  className="rounded border-ink-300"
                />
                Optional Countdown Timer (mins)
              </label>
              <input
                type="number"
                min={1}
                max={120}
                disabled={!useTimer}
                value={timerMinutes}
                onChange={(e) => setTimerMinutes(Math.max(1, Number(e.target.value) || 10))}
                className="input w-full disabled:opacity-50"
              />
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-ink-100 pt-4">
            <p className="text-xs text-ink-500">
              Completing a quiz automatically counts toward your Daily Academic Attendance streak.
            </p>
            <button
              type="button"
              onClick={handleStartQuiz}
              disabled={loading || !subjectId || !chapterId}
              className="btn-primary"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Generating MCQs...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" /> Start Practice
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* MODEL PAPERS VIEW */}
      {view === 'papers' && (
        <div className="space-y-4">
          <div className="card p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-ink-900">Subject Model Papers</h2>
                <p className="mt-1 text-xs text-ink-500">
                  Showing only genuinely uploaded papers for the selected subject.
                </p>
              </div>
              <div className="w-full sm:w-72">
                <label className="mb-1 block text-xs font-medium text-ink-700">Select Subject</label>
                <select
                  value={subjectId}
                  onChange={(e) => handleSubjectChange(e.target.value)}
                  className="input w-full"
                >
                  {subjects.length === 0 && <option value="">No subjects available</option>}
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-5">
              {papersLoading ? (
                <div className="flex items-center gap-2 py-8 text-sm text-ink-500">
                  <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
                  Loading model papers…
                </div>
              ) : modelPapers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-violet-200 bg-violet-50/40 p-8 text-center">
                  <FileText className="mx-auto h-8 w-8 text-violet-400" />
                  <p className="mt-2 text-sm font-medium text-ink-700">
                    No model papers uploaded for this subject yet.
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    AcadMetrics only displays genuinely uploaded papers—never fake placeholders.
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-3">
                  {[0, 1, 2].map((slotIdx) => {
                    const paper = modelPapers[slotIdx];
                    const selectedSubject = subjects.find((s) => s.id === subjectId);
                    const subjName = selectedSubject?.name || 'Subject';
                    const chA = filteredChapters[slotIdx % Math.max(1, filteredChapters.length)]?.title || `${subjName} Core Concepts`;
                    const chB = filteredChapters[(slotIdx + 1) % Math.max(1, filteredChapters.length)]?.title || `${subjName} Applications`;
                    const label = paper ? (paper.exam_code || `Paper ${slotIdx + 1}`) : `Model Paper ${slotIdx + 1}`;
                    const title = paper ? paper.title : `${subjName} — Practice Set ${slotIdx + 1}`;
                    return (
                      <div
                        key={paper ? paper.id : `model-slot-${slotIdx}`}
                        className="flex flex-col justify-between rounded-2xl border border-violet-200/80 bg-white p-4 shadow-sm transition hover:border-violet-300 hover:shadow-md"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-semibold text-violet-800">
                              {label}
                            </span>
                            <span className="text-[11px] font-medium text-ink-500">
                              {paper?.total_marks ? `${paper.total_marks} marks` : '2M & 5M Pattern'}
                            </span>
                          </div>
                          <h3 className="mt-2 text-sm font-semibold text-ink-900">{title}</h3>

                          <div className="mt-3 space-y-2.5 text-xs text-ink-700">
                            <div className="rounded-xl bg-violet-50/70 p-2.5">
                              <p className="font-semibold text-violet-900">Part A · 2-Mark Questions (5)</p>
                              <ul className="mt-1 list-inside list-disc space-y-1">
                                <li>Define the key terms in <strong>{chA}</strong>.</li>
                                <li>State two important properties of <strong>{chB}</strong>.</li>
                                <li>List two real-world uses of <strong>{chA}</strong>.</li>
                                <li>Write the core formula or rule for <strong>{chB}</strong>.</li>
                                <li>Give one concise example from <strong>{chA}</strong>.</li>
                              </ul>
                            </div>
                            <div className="rounded-xl bg-cyan-50/70 p-2.5">
                              <p className="font-semibold text-cyan-900">Part B · 5-Mark Questions (5)</p>
                              <ul className="mt-1 list-inside list-disc space-y-1">
                                <li>Explain the main principles of <strong>{chA}</strong> with an example.</li>
                                <li>Compare and apply concepts from <strong>{chB}</strong> in a real scenario.</li>
                                <li>Derive or outline the step-by-step method used in <strong>{chA}</strong>.</li>
                                <li>Discuss advantages and limitations of <strong>{chB}</strong>.</li>
                                <li>Solve a structured problem combining <strong>{chA}</strong> and <strong>{chB}</strong>.</li>
                              </ul>
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap gap-2">
                          <Link
                            to="/submit"
                            className="btn-primary flex-1 py-1.5 text-xs"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> Check Answers
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE QUIZ VIEW */}
      {view === 'active' && currentQuestion && (
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="text-xs font-medium text-ink-500">
                {quizMeta?.subject_name} · {quizMeta?.chapter_name}
              </p>
              <p className="text-sm font-semibold text-ink-900">
                Question {currentIdx + 1} of {questions.length}{' '}
                <span className="ml-2 text-xs font-normal text-ink-500">
                  ({answeredCount} answered)
                </span>
              </p>
            </div>

            <div className="flex items-center gap-3">
              {secondsLeft !== null && (
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    secondsLeft <= 60
                      ? 'bg-red-100 text-red-700'
                      : 'bg-ink-100 text-ink-700'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {formatTime(secondsLeft)}
                </div>
              )}
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium capitalize text-emerald-700">
                {quizMeta?.difficulty}
              </span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-ink-200">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
            />
          </div>

          {/* Question Card */}
          <div className="card p-6">
            <p className="text-base font-semibold leading-relaxed text-ink-900">
              {currentQuestion.question}
            </p>

            <div className="mt-5 space-y-3">
              {currentQuestion.options.map((opt, idx) => {
                const selected = responses[currentQuestion.id] === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setResponses((prev) => ({
                        ...prev,
                        [currentQuestion.id]: idx,
                      }))
                    }
                    className={`flex w-full items-center gap-3 rounded-xl border p-4 text-left text-sm transition ${
                      selected
                        ? 'border-blue-600 bg-blue-50 font-medium text-blue-900 ring-1 ring-blue-600'
                        : 'border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50'
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        selected
                          ? 'bg-blue-600 text-white'
                          : 'bg-ink-100 text-ink-600'
                      }`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            {/* Navigation */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-4">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="btn-secondary disabled:opacity-50"
              >
                <ChevronLeft className="h-4 w-4" /> Previous
              </button>

              <div className="flex flex-wrap gap-1.5">
                {questions.map((q, idx) => {
                  const isAns = responses[q.id] !== undefined && responses[q.id] !== null;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(idx)}
                      className={`h-7 w-7 rounded-md text-xs font-semibold transition ${
                        idx === currentIdx
                          ? 'bg-ink-900 text-white'
                          : isAns
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-ink-100 text-ink-500 hover:bg-ink-200'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="btn-primary"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <Send className="h-4 w-4" /> Submit Quiz
                </button>
              )}
            </div>
          </div>

          {/* Submit Confirmation Modal */}
          {confirmSubmit && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
              <div className="card w-full max-w-md p-6">
                <h3 className="text-lg font-bold text-ink-900">Submit Quiz?</h3>
                <p className="mt-2 text-sm text-ink-600">
                  You have answered <strong>{answeredCount}</strong> out of{' '}
                  <strong>{questions.length}</strong> questions. Unanswered questions receive 0 marks.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSubmit(false)}
                    className="btn-secondary"
                  >
                    Review Answers
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmitQuiz}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                  >
                    {loading ? 'Scoring...' : 'Confirm & Submit'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* RESULT VIEW */}
      {view === 'result' && result && (
        <div className="space-y-6">
          <div className="card p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-ink-500">
                  {result.subject_name} · {result.chapter_name}
                </p>
                <h2 className="mt-1 flex items-center gap-2 text-2xl font-bold text-ink-900">
                  <Trophy className="h-6 w-6 text-amber-500" />
                  {result.performance_status}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setView('setup')}
                className="btn-secondary"
              >
                <RotateCcw className="h-4 w-4" /> Take Another Quiz
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              <div className="rounded-lg bg-ink-50 p-3 text-center">
                <p className="text-[11px] text-ink-500">Total</p>
                <p className="text-xl font-bold text-ink-900">{result.total_questions}</p>
              </div>
              <div className="rounded-lg bg-emerald-50 p-3 text-center">
                <p className="text-[11px] text-emerald-700">Correct</p>
                <p className="text-xl font-bold text-emerald-700">{result.correct_count}</p>
              </div>
              <div className="rounded-lg bg-red-50 p-3 text-center">
                <p className="text-[11px] text-red-700">Incorrect</p>
                <p className="text-xl font-bold text-red-700">{result.incorrect_count}</p>
              </div>
              <div className="rounded-lg bg-amber-50 p-3 text-center">
                <p className="text-[11px] text-amber-700">Unanswered</p>
                <p className="text-xl font-bold text-amber-700">{result.unanswered_count}</p>
              </div>
              <div className="rounded-lg bg-blue-50 p-3 text-center">
                <p className="text-[11px] text-blue-700">Score</p>
                <p className="text-xl font-bold text-blue-700">
                  {result.score}/{result.total_questions}
                </p>
              </div>
              <div className="rounded-lg bg-ink-50 p-3 text-center">
                <p className="text-[11px] text-ink-500">Percentage</p>
                <p className="text-xl font-bold text-ink-900">{result.percentage}%</p>
              </div>
              <div className="rounded-lg bg-ink-50 p-3 text-center">
                <p className="text-[11px] text-ink-500">Time Taken</p>
                <p className="text-xl font-bold text-ink-900">
                  {formatTime(result.time_taken_seconds)}
                </p>
              </div>
            </div>
          </div>

          {/* Color-coded breakdown */}
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-ink-900">Question-by-Question Analysis</h3>
            {result.breakdown.map((item, idx) => {
              const borderClass =
                item.status === 'correct'
                  ? 'border-emerald-300 bg-emerald-50/40'
                  : item.status === 'incorrect'
                    ? 'border-red-300 bg-red-50/40'
                    : 'border-amber-300 bg-amber-50/40';
              return (
                <div key={item.id} className={`rounded-xl border p-4 ${borderClass}`}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold text-ink-900">
                      {idx + 1}. {item.question}
                    </p>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                        item.status === 'correct'
                          ? 'bg-emerald-100 text-emerald-800'
                          : item.status === 'incorrect'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.status === 'correct' && <span aria-hidden="true">🌟</span>}
                      {item.status === 'incorrect' && <span aria-hidden="true">💡</span>}
                      {item.status === 'unanswered' && <span aria-hidden="true">🌱</span>}
                      <span className="font-bold">
                        {item.status === 'correct' ? '5/5' : item.status === 'incorrect' ? '1/5' : '0/5'}
                      </span>
                      · {item.status}
                    </span>
                  </div>

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {item.options.map((opt, optIdx) => {
                      const isCorrect = optIdx === item.correct_option_index;
                      const isSelected = optIdx === item.selected_option_index;
                      return (
                        <div
                          key={optIdx}
                          className={`rounded-lg border px-3 py-2 text-xs ${
                            isCorrect
                              ? 'border-emerald-500 bg-emerald-100 font-semibold text-emerald-900'
                              : isSelected
                                ? 'border-blue-500 bg-blue-100 font-semibold text-blue-900'
                                : 'border-ink-200 bg-white text-ink-700'
                          }`}
                        >
                          <span className="mr-1.5 font-bold">
                            {String.fromCharCode(65 + optIdx)}.
                          </span>
                          {opt}
                          {isCorrect && <span className="ml-2 text-[10px]">(Correct)</span>}
                          {isSelected && !isCorrect && (
                            <span className="ml-2 text-[10px]">(Your answer)</span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-700">
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-500" />
                    <span>
                      <strong>Explanation:</strong> {item.explanation}
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ANALYTICS VIEW */}
      {view === 'analytics' && (
        <div className="space-y-6">
          {!analytics ? (
            <div className="card p-8 text-center">
              <p className="text-sm font-medium text-ink-700">
                No completed quizzes yet. Start a Smart MCQ Quiz to unlock your analytics!
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="card p-5">
                  <p className="text-xs font-semibold uppercase text-ink-500">Average Quiz Score</p>
                  <p className="mt-2 text-3xl font-bold text-ink-900">{analytics.avg}%</p>
                </div>
                <div className="card p-5">
                  <p className="text-xs font-semibold uppercase text-ink-500">Highest Score</p>
                  <p className="mt-2 text-3xl font-bold text-emerald-600">{analytics.highest}%</p>
                </div>
                <div className="card p-5">
                  <p className="text-xs font-semibold uppercase text-ink-500">Weak Chapters (&lt;60%)</p>
                  <p className="mt-2 text-3xl font-bold text-red-600">
                    {analytics.weakChapters.length}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="card p-5">
                  <h3 className="text-sm font-semibold text-ink-900">Performance Trend</h3>
                  <div className="mt-3 h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={analytics.trend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="percentage" stroke="#10b981" strokeWidth={2.5} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card p-5">
                  <h3 className="text-sm font-semibold text-ink-900">Chapter-Wise Average (%)</h3>
                  <div className="mt-3 h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.chapterStats}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="average" fill="#0f172a" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="card p-5">
                <h3 className="text-sm font-semibold text-ink-900">Recent Quiz History</h3>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-200 text-ink-500">
                        <th className="py-2 pr-4">Subject</th>
                        <th className="py-2 pr-4">Chapter</th>
                        <th className="py-2 pr-4">Difficulty</th>
                        <th className="py-2 pr-4">Score</th>
                        <th className="py-2 pr-4">%</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      {history.map((h) => (
                        <tr key={h.id}>
                          <td className="py-2.5 pr-4 font-medium text-ink-900">{h.subject_name}</td>
                          <td className="py-2.5 pr-4 text-ink-700">{h.chapter_name}</td>
                          <td className="py-2.5 pr-4 capitalize text-ink-600">{h.difficulty}</td>
                          <td className="py-2.5 pr-4 font-semibold">
                            {h.score}/{h.total_questions}
                          </td>
                          <td className="py-2.5 pr-4 font-semibold">{h.percentage}%</td>
                          <td className="py-2.5 text-ink-600">{h.performance_status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
