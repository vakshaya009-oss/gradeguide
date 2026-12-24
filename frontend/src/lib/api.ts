import { API_BASE_URL } from './config';
import { supabase } from './supabase';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  return headers;
}

async function requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers as Record<string, string> | undefined),
    },
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.detail) detail = String(errBody.detail);
    } catch {
      // Keep default detail
    }
    throw new Error(detail);
  }
  return (await response.json()) as T;
}

export const backendApi = {
  health() {
    return requestJson<{
      status: string;
      engine_version: string;
      grading_uses_llm: boolean;
      supabase_configured: boolean;
      doubt_chatbot_configured: boolean;
    }>('/health');
  },

  extractTextbook(textbookId: string) {
    return requestJson<{
      textbook_id: string;
      extraction_status: string;
      total_pages: number;
    }>(`/api/admin/textbooks/${textbookId}/extract`, { method: 'POST' });
  },

  extractSubmissionOcr(submissionId: string) {
    return requestJson<{
      submission_id: string;
      status: string;
      average_ocr_confidence: number;
      has_flagged_text: boolean;
      pages: Array<{
        page_order: number;
        ocr_text: string;
        ocr_confidence: number;
        low_confidence_flag: boolean;
      }>;
      segmented_answers: Array<{
        question_number: string;
        raw_text: string;
        ocr_confidence: number | null;
        low_confidence_words: string[];
      }>;
      marks_decided: false;
    }>(`/api/submissions/${submissionId}/ocr`, { method: 'POST' });
  },

  evaluateSubmission(submissionId: string) {
    return requestJson<{
      submission_id: string;
      status: string;
      report: unknown;
    }>(`/api/submissions/${submissionId}/evaluate`, { method: 'POST' });
  },

  overrideResult(
    resultId: string,
    manualOverrideMarks: number,
    manualOverrideNotes: string,
    correctedOcrText?: string
  ) {
    return requestJson<{
      result_id: string;
      submission_id: string;
      total_marks_awarded: number;
      percentage: number;
      has_flagged_answers: boolean;
    }>(`/api/admin/results/${resultId}/override`, {
      method: 'POST',
      body: JSON.stringify({
        manual_override_marks: manualOverrideMarks,
        manual_override_notes: manualOverrideNotes,
        ...(correctedOcrText !== undefined ? { corrected_ocr_text: correctedOcrText } : {}),
      }),
    });
  },

  testEvaluateEngine(payload: {
    ocr_text: string;
    average_ocr_confidence?: number | null;
    rubrics: unknown[];
  }) {
    return requestJson<{
      total_marks_awarded: number;
      total_max_marks: number;
      percentage: number;
      has_flagged_answers: boolean;
      engine_version: string;
      question_results: Array<{
        question_id: string;
        question_number: string;
        extracted_answer: string;
        marks_awarded: number;
        max_marks: number;
        deductions_total: number;
        status: string;
        highlight_color: 'green' | 'red' | 'yellow';
        flagged_for_review: boolean;
        flag_reasons: string[];
        matched_concepts: Array<{ concept_label: string; marks_awarded: number; marks_allocated: number; reason: string }>;
        missing_concepts: Array<{ concept_label: string; reason: string }>;
        incorrect_concepts: Array<{ concept_label: string; reason: string }>;
        rule_trace: Array<{ step: string; rule: string; delta: number; running_total: number; detail: string }>;
        textbook_reference_answer: string;
        chapter_reference: string | null;
        textbook_page_reference: string | null;
      }>;
    }>('/api/engine/test-evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  askDoubtChatbot(message: string, subjectId?: string | null) {
    return requestJson<{ reply: string; grading_capability: false }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message, subject_id: subjectId || null }),
    });
  },

  askStudyAssistant(payload: {
    message: string;
    subject_id?: string | null;
    semester?: string | null;
    max_marks?: number | null;
    mode?: 'explain' | 'answer' | 'revision' | 'questions';
  }) {
    return requestJson<{
      reply: string;
      source_type: 'textbook' | 'llm' | 'hybrid';
      source_label: string;
      llm_used: boolean;
      grading_capability: false;
    }>('/api/study-assistant', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async downloadAnnotatedScript(submissionId: string): Promise<void> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/submissions/${submissionId}/annotated-script`, {
      headers,
    });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gradeguide-annotated-${submissionId.slice(0, 8)}.html`;
    a.click();
    URL.revokeObjectURL(url);
  },

  async downloadStudyGuidePdf(payload: {
    subject_name: string;
    semester?: string;
    unit?: string;
    weak_topics?: string[];
  }): Promise<void> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/study-guide/pdf`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`PDF generation failed (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gradeguide-study-${payload.subject_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  },

  getAdminLlmUsage() {
    return requestJson<{
      total_calls: number;
      successful_calls: number;
      error_calls: number;
      disabled_calls: number;
      gemini_configured: boolean;
      gemini_model: string;
      recent_events: Array<{
        timestamp: string;
        feature: string;
        status: string;
        source_type: string;
        detail: string;
      }>;
    }>('/api/admin/llm-usage');
  },

  generateSmartQuiz(payload: {
    subject_id: string;
    chapter_id: string;
    semester?: string | null;
    question_count: 5 | 10 | 15 | 20;
    difficulty: 'easy' | 'medium' | 'hard';
    timer_minutes?: number | null;
  }) {
    return requestJson<{
      quiz_id: string;
      subject_name: string;
      chapter_name: string;
      difficulty: 'easy' | 'medium' | 'hard';
      timer_minutes: number | null;
      source_type: 'textbook' | 'llm' | 'hybrid';
      total_questions: number;
      questions: Array<{ id: string; question: string; options: string[] }>;
    }>('/api/quiz/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitSmartQuiz(
    quizId: string,
    payload: { responses: Record<string, number | null>; time_taken_seconds: number }
  ) {
    return requestJson<{
      quiz_id: string;
      subject_name: string;
      chapter_name: string;
      difficulty: string;
      time_taken_seconds: number;
      completed_at: string;
      total_questions: number;
      correct_count: number;
      incorrect_count: number;
      unanswered_count: number;
      score: number;
      percentage: number;
      performance_status: string;
      breakdown: Array<{
        id: string;
        question: string;
        options: string[];
        selected_option_index: number | null;
        correct_option_index: number;
        status: 'correct' | 'incorrect' | 'unanswered';
        marks: number;
        explanation: string;
      }>;
    }>(`/api/quiz/${quizId}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getQuizHistory() {
    return requestJson<
      Array<{
        id: string;
        subject_id: string | null;
        chapter_id: string | null;
        subject_name: string | null;
        chapter_name: string | null;
        semester: string | null;
        difficulty: string;
        question_count: number;
        source_type: string;
        score: number;
        total_questions: number;
        correct_count: number;
        incorrect_count: number;
        unanswered_count: number;
        percentage: number;
        time_taken_seconds: number;
        performance_status: string;
        completed_at: string | null;
      }>
    >('/api/quiz/history');
  },

  smartCheckSubmission(submissionId: string) {
    return requestJson<{
      submission_id: string;
      has_textbook_context: boolean;
      items: Array<{
        label: string;
        student_answer: string;
        status: 'correct' | 'partial' | 'incorrect';
        highlight_color: 'green' | 'yellow' | 'red';
        correct_answer: string;
        explanation: string;
        answer_source: 'textbook' | 'llm' | 'hybrid';
      }>;
    }>(`/api/submissions/${submissionId}/smart-check`, {
      method: 'POST',
    });
  },
};
