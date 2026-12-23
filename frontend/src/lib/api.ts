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

  evaluateSubmission(submissionId: string) {
    return requestJson<{
      submission_id: string;
      status: string;
      report: unknown;
    }>(`/api/submissions/${submissionId}/evaluate`, { method: 'POST' });
  },

  overrideResult(resultId: string, manualOverrideMarks: number, manualOverrideNotes: string) {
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
};
