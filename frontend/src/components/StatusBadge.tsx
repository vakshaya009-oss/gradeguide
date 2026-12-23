import React from 'react';
import { CheckCircle2, Clock, AlertCircle, XCircle, HelpCircle, ShieldCheck } from 'lucide-react';
import type { AnswerStatus, ExtractionStatus, HighlightColor, SubmissionStatus } from '../types';

export const HighlightBadge: React.FC<{ color: HighlightColor; status: AnswerStatus }> = ({
  color,
  status,
}) => {
  const styles: Record<HighlightColor, string> = {
    green: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    red: 'bg-red-100 text-red-800 border-red-200',
    yellow: 'bg-amber-100 text-amber-900 border-amber-200',
  };
  const labels: Record<AnswerStatus, string> = {
    correct: 'Correct',
    partial: 'Partial Marks',
    incorrect: 'Incorrect',
    uncertain: 'Uncertain · Review',
  };
  const Icon =
    color === 'green' ? CheckCircle2 : color === 'red' ? XCircle : HelpCircle;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles[color]}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {labels[status]}
    </span>
  );
};

export const SubmissionStatusBadge: React.FC<{ status: SubmissionStatus }> = ({ status }) => {
  const config: Record<SubmissionStatus, { label: string; cls: string; icon: React.ReactNode }> = {
    uploaded: {
      label: 'Uploaded',
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
      icon: <Clock className="h-3.5 w-3.5" />,
    },
    ocr_processing: {
      label: 'OCR Extracting',
      cls: 'bg-sky-100 text-sky-800 border-sky-200',
      icon: <Clock className="h-3.5 w-3.5" />,
    },
    evaluating: {
      label: 'Evaluating Rules',
      cls: 'bg-indigo-100 text-indigo-800 border-indigo-200',
      icon: <Clock className="h-3.5 w-3.5" />,
    },
    evaluated: {
      label: 'Evaluated',
      cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    },
    needs_review: {
      label: 'Needs Review',
      cls: 'bg-amber-100 text-amber-900 border-amber-200',
      icon: <AlertCircle className="h-3.5 w-3.5" />,
    },
    reviewed: {
      label: 'Reviewed',
      cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      icon: <ShieldCheck className="h-3.5 w-3.5" />,
    },
    failed: {
      label: 'Failed',
      cls: 'bg-red-100 text-red-800 border-red-200',
      icon: <XCircle className="h-3.5 w-3.5" />,
    },
  };
  const item = config[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${item.cls}`}
    >
      {item.icon}
      {item.label}
    </span>
  );
};

export const ExtractionStatusBadge: React.FC<{ status: ExtractionStatus }> = ({ status }) => {
  const map: Record<ExtractionStatus, string> = {
    pending: 'bg-slate-100 text-slate-700 border-slate-200',
    processing: 'bg-sky-100 text-sky-800 border-sky-200',
    completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    failed: 'bg-red-100 text-red-800 border-red-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${map[status]}`}
    >
      {status}
    </span>
  );
};
