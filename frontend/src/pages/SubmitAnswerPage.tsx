import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  FileText,
  ImagePlus,
  RefreshCw,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { CameraCapture } from '../components/CameraCapture';
import type { Examination, Subject } from '../types';

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB (matches Supabase answer-sheets bucket)
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

interface StagedPage {
  id: string;
  file: File;
  previewUrl: string | null;
  sourceType: 'camera' | 'gallery' | 'pdf';
}

export const SubmitAnswerPage: React.FC = () => {
  const { user, configured } = useAuth();
  const navigate = useNavigate();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [examinations, setExaminations] = useState<Examination[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [examinationId, setExaminationId] = useState('');

  const [pages, setPages] = useState<StagedPage[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [retakeTargetId, setRetakeTargetId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [stageMessage, setStageMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase
      .from('subjects')
      .select('*')
      .order('name')
      .then(({ data }) => setSubjects((data as Subject[]) || []));
  }, []);

  useEffect(() => {
    if (!supabase || !subjectId) {
      setExaminations([]);
      setExaminationId('');
      return;
    }
    supabase
      .from('examinations')
      .select('*')
      .eq('subject_id', subjectId)
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        const list = (data as Examination[]) || [];
        setExaminations(list);
        if (list.length > 0) setExaminationId(list[0].id);
        else setExaminationId('');
      });
  }, [subjectId]);

  const addFiles = (fileList: FileList | null, sourceType: 'gallery' | 'pdf') => {
    if (!fileList) return;
    setError(null);
    const additions: StagedPage[] = [];
    const rejected: string[] = [];

    Array.from(fileList).forEach((file) => {
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        rejected.push(`${file.name}: unsupported type (${file.type || 'unknown'}). Use JPG, PNG, WebP, or PDF.`);
        return;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        rejected.push(`${file.name}: exceeds 25 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`);
        return;
      }
      const isImage = file.type.startsWith('image/');
      additions.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: isImage ? URL.createObjectURL(file) : null,
        sourceType,
      });
    });

    if (rejected.length > 0) {
      setError(rejected.join(' '));
    }
    if (additions.length > 0) {
      setPages((prev) => [...prev, ...additions]);
    }
  };

  const handleCameraCaptured = (file: File, previewUrl: string) => {
    if (retakeTargetId) {
      setPages((prev) =>
        prev.map((p) => {
          if (p.id !== retakeTargetId) return p;
          if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
          return { ...p, file, previewUrl, sourceType: 'camera' };
        })
      );
      setRetakeTargetId(null);
    } else {
      setPages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file,
          previewUrl,
          sourceType: 'camera',
        },
      ]);
    }
    setCameraOpen(false);
  };

  const handleDeletePage = (id: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const movePage = (index: number, delta: -1 | 1) => {
    setPages((prev) => {
      const next = [...prev];
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= next.length) return prev;
      [next[index], next[targetIdx]] = [next[targetIdx], next[index]];
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!supabase || !user) {
      setError('Please configure Supabase and sign in before submitting answer sheets.');
      return;
    }
    if (!subjectId || !examinationId) {
      setError('Select a subject and published examination.');
      return;
    }
    if (pages.length === 0) {
      setError('Capture or upload at least one answer sheet page.');
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      setStageMessage('Creating submission record in Supabase...');
      const { data: subRow, error: subErr } = await supabase
        .from('submissions')
        .insert({
          student_id: user.id,
          subject_id: subjectId,
          examination_id: examinationId,
          status: 'uploaded',
        })
        .select('id')
        .single();

      if (subErr || !subRow) throw subErr || new Error('Failed to create submission.');
      const submissionId = subRow.id as string;

      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        setStageMessage(`Uploading page ${i + 1} of ${pages.length} to Supabase Storage...`);
        const safeName = page.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `${user.id}/${submissionId}/page_${i + 1}_${safeName}`;

        const { error: uploadErr } = await supabase.storage
          .from('answer-sheets')
          .upload(storagePath, page.file, {
            contentType: page.file.type || 'application/octet-stream',
            upsert: false,
          });
        if (uploadErr) throw uploadErr;

        const { error: pageErr } = await supabase.from('submission_pages').insert({
          submission_id: submissionId,
          page_order: i + 1,
          storage_path: storagePath,
          file_name: page.file.name,
          mime_type: page.file.type || 'image/jpeg',
          source_type: page.sourceType,
        });
        if (pageErr) throw pageErr;
      }

      setStageMessage('Submission saved with status: Uploaded. Redirecting...');
      navigate(`/results/${submissionId}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Submission or evaluation failed. Check that the Python backend and Tesseract OCR are running.'
      );
    } finally {
      setSubmitting(false);
      setStageMessage(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <img
          src="/submit-helper.jpg"
          alt="Study helper"
          className="h-14 w-14 shrink-0 rounded-2xl border border-violet-200/70 bg-white object-cover shadow-sm"
        />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900">Submit Answer Sheet</h1>
          <p className="mt-1 text-sm text-ink-500">
            Capture handwritten pages using your camera or upload images/PDFs for deterministic
            rule-based evaluation.
          </p>
        </div>
      </div>

      {/* Step 1: Subject & Exam Selection */}
      <div className="card grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <label className="label-text">Subject</label>
          <select
            className="input-field"
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
            disabled={!configured}
          >
            <option value="">Select subject...</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-text">Examination</label>
          <select
            className="input-field"
            value={examinationId}
            onChange={(e) => setExaminationId(e.target.value)}
            disabled={!configured || !subjectId || examinations.length === 0}
          >
            <option value="">
              {subjectId && examinations.length === 0
                ? 'No published exams for this subject'
                : 'Select examination...'}
            </option>
            {examinations.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} ({ex.total_marks} marks)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Step 2: Capture / Upload Controls */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setRetakeTargetId(null);
              setCameraOpen(true);
            }}
            className="btn-primary"
          >
            <Camera className="h-4 w-4" /> Capture with Camera
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary"
          >
            <ImagePlus className="h-4 w-4" /> Upload from Gallery
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files, 'gallery');
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => pdfInputRef.current?.click()}
            className="btn-secondary"
          >
            <Upload className="h-4 w-4" /> Upload PDF Sheet
          </button>
          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files, 'pdf');
              e.target.value = '';
            }}
          />
        </div>

        {/* Captured Pages Grid */}
        <div className="mt-5">
          {pages.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-ink-200 bg-ink-50 py-14 text-center">
              <Camera className="h-8 w-8 text-ink-400" />
              <p className="mt-2 text-sm font-medium text-ink-700">
                No answer sheet pages added yet
              </p>
              <p className="mt-1 text-xs text-ink-500">
                Add one or more photos or PDF pages. You can preview, retake, reorder, or delete
                them before submitting.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {pages.map((page, index) => (
                <div
                  key={page.id}
                  className="overflow-hidden rounded-xl border border-ink-200 bg-white shadow-sm"
                >
                  <div className="relative flex h-52 items-center justify-center bg-ink-100">
                    {page.previewUrl ? (
                      <img
                        src={page.previewUrl}
                        alt={`Page ${index + 1}`}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center text-ink-500">
                        <FileText className="h-10 w-10" />
                        <span className="mt-1 text-xs font-medium">{page.file.name}</span>
                      </div>
                    )}
                    <span className="absolute left-2 top-2 rounded-full bg-ink-900/85 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      Page {index + 1}
                    </span>
                    <span className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-700">
                      {page.sourceType}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1 border-t border-ink-100 p-2">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => movePage(index, -1)}
                        disabled={index === 0}
                        className="rounded-md p-1.5 text-ink-600 hover:bg-ink-100 disabled:opacity-30"
                        title="Move earlier"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => movePage(index, 1)}
                        disabled={index === pages.length - 1}
                        className="rounded-md p-1.5 text-ink-600 hover:bg-ink-100 disabled:opacity-30"
                        title="Move later"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex gap-1">
                      {page.sourceType !== 'pdf' && (
                        <button
                          type="button"
                          onClick={() => {
                            setRetakeTargetId(page.id);
                            setCameraOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-700 hover:bg-ink-100"
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Retake
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeletePage(page.id)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}
      {stageMessage && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          {stageMessage}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || !configured || pages.length === 0 || !examinationId}
          className="btn-primary px-6 py-2.5"
        >
          <Send className="h-4 w-4" />
          {submitting ? 'Uploading Pages...' : 'Submit Answer Sheet'}
        </button>
      </div>

      {cameraOpen && (
        <CameraCapture
          onCapture={handleCameraCaptured}
          onClose={() => {
            setCameraOpen(false);
            setRetakeTargetId(null);
          }}
          retakeLabel={
            retakeTargetId
              ? `Page ${pages.findIndex((p) => p.id === retakeTargetId) + 1}`
              : undefined
          }
        />
      )}
    </div>
  );
};
