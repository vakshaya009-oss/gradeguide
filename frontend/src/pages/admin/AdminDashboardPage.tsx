import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  FileText,
  Scale,
  Users,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface AdminStats {
  students: number;
  textbooks: number;
  exams: number;
  questions: number;
  flaggedReviews: number;
  submissions: number;
}

export const AdminDashboardPage: React.FC = () => {
  const [stats, setStats] = useState<AdminStats>({
    students: 0,
    textbooks: 0,
    exams: 0,
    questions: 0,
    flaggedReviews: 0,
    submissions: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const [
          { count: students },
          { count: textbooks },
          { count: exams },
          { count: questions },
          { count: flaggedReviews },
          { count: submissions },
        ] = await Promise.all([
          supabase!.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'student'),
          supabase!.from('textbooks').select('id', { count: 'exact', head: true }),
          supabase!.from('examinations').select('id', { count: 'exact', head: true }),
          supabase!.from('exam_questions').select('id', { count: 'exact', head: true }),
          supabase!
            .from('evaluation_results')
            .select('id', { count: 'exact', head: true })
            .eq('flagged_for_review', true),
          supabase!.from('submissions').select('id', { count: 'exact', head: true }),
        ]);

        if (!cancelled) {
          setStats({
            students: students ?? 0,
            textbooks: textbooks ?? 0,
            exams: exams ?? 0,
            questions: questions ?? 0,
            flaggedReviews: flaggedReviews ?? 0,
            submissions: submissions ?? 0,
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const cards = [
    {
      label: 'Registered Students',
      value: stats.students,
      icon: <Users className="h-5 w-5 text-ink-600" />,
      to: '/admin/students',
    },
    {
      label: 'Pending Review Flags',
      value: stats.flaggedReviews,
      icon: <AlertTriangle className="h-5 w-5 text-amber-600" />,
      to: '/admin/review',
      highlight: stats.flaggedReviews > 0,
    },
    {
      label: 'Textbooks Indexed',
      value: stats.textbooks,
      icon: <BookOpen className="h-5 w-5 text-ink-600" />,
      to: '/admin/textbooks',
    },
    {
      label: 'Examinations',
      value: stats.exams,
      icon: <FileText className="h-5 w-5 text-ink-600" />,
      to: '/admin/exams',
    },
    {
      label: 'Configured Rubrics',
      value: stats.questions,
      icon: <Scale className="h-5 w-5 text-ink-600" />,
      to: '/admin/rubrics',
    },
    {
      label: 'Total Submissions',
      value: stats.submissions,
      icon: <ClipboardCheck className="h-5 w-5 text-emerald-600" />,
      to: '/admin/review',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.label}
            to={c.to}
            className={`card group flex flex-col justify-between p-5 transition hover:border-ink-400 hover:shadow-md ${
              c.highlight ? 'border-amber-300 bg-amber-50/40' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                {c.label}
              </p>
              {c.icon}
            </div>
            <div className="mt-4 flex items-end justify-between">
              <p className="text-3xl font-bold text-ink-900">
                {loading ? '…' : c.value}
              </p>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-600 group-hover:text-ink-900">
                Manage <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </Link>
        ))}
      </div>

      <div className="card p-5">
        <h2 className="text-base font-semibold text-ink-900">Quick Admin Workflow</h2>
        <p className="mt-1 text-sm text-ink-500">
          All counts above are queried live from Supabase. No fake evaluation data is shown.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Link to="/admin/textbooks" className="btn-secondary justify-start">
            <BookOpen className="h-4 w-4" /> 1. Manage Textbooks
          </Link>
          <Link to="/admin/exams" className="btn-secondary justify-start">
            <FileText className="h-4 w-4" /> 2. Create Exams
          </Link>
          <Link to="/admin/rubrics" className="btn-secondary justify-start">
            <Scale className="h-4 w-4" /> 3. Configure Rubrics
          </Link>
          <Link to="/admin/review" className="btn-secondary justify-start">
            <ClipboardCheck className="h-4 w-4" /> 4. Review Flagged
          </Link>
        </div>
      </div>
    </div>
  );
};
