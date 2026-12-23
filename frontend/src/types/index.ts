export type UserRole = 'student' | 'admin';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  student_id_code: string | null;
  grade_level: string | null;
  institution: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Subject {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  grade_level: string | null;
  created_at: string;
}

export interface Chapter {
  id: string;
  subject_id: string;
  chapter_number: number;
  title: string;
  description: string | null;
  start_page: number | null;
  end_page: number | null;
}

export interface Topic {
  id: string;
  chapter_id: string;
  title: string;
  summary: string | null;
  page_start: number | null;
  page_end: number | null;
  order_index: number;
}

export type ExtractionStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface Textbook {
  id: string;
  subject_id: string;
  chapter_id: string | null;
  topic_id: string | null;
  title: string;
  edition: string | null;
  author: string | null;
  storage_path: string;
  file_name: string;
  file_size_bytes: number | null;
  total_pages: number | null;
  extraction_status: ExtractionStatus;
  extraction_error: string | null;
  extracted_at: string | null;
  created_at: string;
  subjects?: { name: string } | null;
  chapters?: { chapter_number: number; title: string } | null;
  topics?: { title: string } | null;
}

export interface TextbookPage {
  id: string;
  textbook_id: string;
  page_number: number;
  content: string;
  detected_heading: string | null;
  word_count: number;
}

export interface Examination {
  id: string;
  subject_id: string;
  title: string;
  exam_code: string | null;
  description: string | null;
  exam_date: string | null;
  total_marks: number;
  passing_percentage: number;
  is_published: boolean;
  created_at: string;
  subjects?: { name: string; code: string | null } | null;
}

export interface MarkingRules {
  fuzzy_threshold: number;
  min_ocr_confidence_threshold: number;
  require_exact_order: boolean;
  allow_partial_marks: boolean;
  case_sensitive: boolean;
  max_negative_deduction: number;
  minimum_score_floor: number;
  partial_match_ratio: number;
  min_word_count: number;
  ambiguity_margin: number;
}

export interface RubricConcept {
  id: string;
  question_id: string;
  concept_label: string;
  description: string | null;
  expected_keywords: string[];
  accepted_synonyms: Record<string, string[]>;
  incorrect_indicators: string[];
  marks_allocated: number;
  missing_deduction: number;
  incorrect_deduction: number;
  is_mandatory: boolean;
  match_mode: 'any' | 'all' | 'threshold';
  min_keyword_matches: number;
  order_index: number;
}

export interface ExamQuestion {
  id: string;
  examination_id: string;
  subject_id: string;
  chapter_id: string | null;
  topic_id: string | null;
  textbook_id: string | null;
  question_number: string;
  question_text: string;
  reference_answer: string;
  textbook_excerpt: string | null;
  textbook_page_start: number | null;
  textbook_page_end: number | null;
  max_marks: number;
  marking_rules: MarkingRules;
  is_verified: boolean;
  verified_at: string | null;
  chapters?: { chapter_number: number; title: string } | null;
  topics?: { title: string } | null;
  rubric_concepts?: RubricConcept[];
}

export type SubmissionStatus =
  | 'uploaded'
  | 'ocr_processing'
  | 'evaluating'
  | 'evaluated'
  | 'needs_review'
  | 'reviewed'
  | 'failed';

export interface Submission {
  id: string;
  student_id: string;
  subject_id: string;
  examination_id: string;
  status: SubmissionStatus;
  combined_ocr_text: string | null;
  average_ocr_confidence: number | null;
  total_marks_awarded: number | null;
  total_max_marks: number | null;
  percentage: number | null;
  has_flagged_answers: boolean;
  evaluation_engine_version: string | null;
  error_message: string | null;
  submitted_at: string;
  evaluated_at: string | null;
  reviewed_at: string | null;
  subjects?: { name: string; code: string | null } | null;
  examinations?: { title: string; exam_code: string | null; exam_date: string | null } | null;
  profiles?: { full_name: string; email: string; student_id_code: string | null } | null;
}

export interface KeywordMatchDetail {
  expected_term: string;
  matched_text: string;
  match_type: 'exact' | 'synonym' | 'stem' | 'fuzzy';
  similarity: number;
  position: number;
  negated: boolean;
}

export interface ConceptMatchResult {
  concept_id: string;
  concept_label: string;
  marks_allocated: number;
  marks_awarded: number;
  missing_deduction_applied: number;
  incorrect_deduction_applied: number;
  status: 'matched' | 'partial' | 'missing' | 'incorrect' | 'ambiguous';
  matched_keywords: KeywordMatchDetail[];
  missing_keywords: string[];
  incorrect_hits: string[];
  is_mandatory: boolean;
  reason: string;
}

export interface RuleTraceEntry {
  step: string;
  rule: string;
  delta: number;
  running_total: number;
  detail: string;
}

export type AnswerStatus = 'correct' | 'incorrect' | 'uncertain' | 'partial';
export type HighlightColor = 'green' | 'red' | 'yellow';

export interface EvaluationResult {
  id: string;
  submission_id: string;
  question_id: string;
  question_number: string;
  extracted_answer: string;
  ocr_confidence: number | null;
  marks_awarded: number;
  max_marks: number;
  deductions_total: number;
  status: AnswerStatus;
  highlight_color: HighlightColor;
  matched_concepts: ConceptMatchResult[];
  missing_concepts: ConceptMatchResult[];
  incorrect_concepts: ConceptMatchResult[];
  rule_trace: RuleTraceEntry[];
  flagged_for_review: boolean;
  flag_reasons: string[];
  textbook_reference_answer: string;
  chapter_reference: string | null;
  textbook_page_reference: string | null;
  manual_override_marks: number | null;
  manual_override_notes: string | null;
  reviewed_at: string | null;
  exam_questions?: { question_text: string } | null;
  submissions?: {
    id: string;
    student_id: string;
    subjects?: { name: string } | null;
    examinations?: { title: string } | null;
    profiles?: { full_name: string; email: string } | null;
  } | null;
}

export interface DoubtChatMessage {
  id: string;
  student_id: string;
  subject_id: string | null;
  role: 'user' | 'assistant';
  message: string;
  created_at: string;
}

export type AttendanceActivityType =
  | 'exam_submission'
  | 'practice_quiz'
  | 'mock_test'
  | 'revision_session';

export interface AcademicAttendance {
  id: string;
  student_id: string;
  activity_date: string; // YYYY-MM-DD (student local date)
  activity_type: AttendanceActivityType;
  completion_status: 'completed' | 'incomplete';
  reference_id?: string | null;
  created_at: string;
}
