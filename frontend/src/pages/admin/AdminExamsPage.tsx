import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import type { Examination, Subject } from '../../types';

export const AdminExamsPage: React.FC = () => {
  const { user, configured } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);

  const [subjectId, setSubjectId] = useState('');
  const [title, setTitle] = useState('');
  const [examCode, setExamCode] = useState('');
  const [examDate, setExamDate] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    if (!supabase) return;
    const [{ data: subj }, { data: ex }] = await Promise.all([
      supabase.from('subjects').select('*').order('name'),
      supabase
        .from('examinations')
        .select('*, subjects(name, code)')
        .order('created_at', { ascending: false }),
    ]);
    setSubjects((subj as Subject[]) || []);
    setExams((ex as Examination[]) || []);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !subjectId || !title.trim()) return;
    setError(null);
    const { error: err } = await supabase.from('examinations').insert({
      subject_id: subjectId,
      title: title.trim(),
      exam_code: examCode.trim() || null,
      exam_date: examDate || null,
      description: description.trim() || null,
      is_published: false,
      created_by: user?.id ?? null,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setTitle('');
    setExamCode('');
    setExamDate('');
    setDescription('');
    await loadData();
  };

  const togglePublish = async (exam: Examination) => {
    if (!supabase) return;
    await supabase
      .from('examinations')
      .update({ is_published: !exam.is_published })
      .eq('id', exam.id);
    await loadData();
  };

  const handleDelete = async (id: string) => {
    if (!supabase) return;
    await supabase.from('examinations').delete().eq('id', id);
    await loadData();
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <form onSubmit={handleCreate} className="card space-y-4 p-5">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink-900">
          <Plus className="h-4 w-4" /> Create Examination
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label-text">Subject</label>
            <select
              required
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="input-field"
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
          <div className="lg:col-span-2">
            <label className="label-text">Examination Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Mid-Term Biology Examination"
              className="input-field"
              disabled={!configured}
            />
          </div>
          <div>
            <label className="label-text">Exam Code</label>
            <input
              type="text"
              value={examCode}
              onChange={(e) => setExamCode(e.target.value)}
              placeholder="e.g., BIO-MT-01"
              className="input-field"
              disabled={!configured}
            />
          </div>
          <div>
            <label className="label-text">Exam Date</label>
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="input-field"
              disabled={!configured}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="label-text">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Chapters covered / instructions"
              className="input-field"
              disabled={!configured}
            />
          </div>
        </div>
        <button type="submit" disabled={!configured} className="btn-primary">
          <Plus className="h-4 w-4" /> Create Examination
        </button>
      </form>

      <div className="card overflow-hidden">
        <div className="border-b border-ink-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-ink-900">Examinations</h2>
        </div>
        {exams.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-500">No examinations created yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50 text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-5 py-3">Title</th>
                  <th className="px-5 py-3">Subject</th>
                  <th className="px-5 py-3">Total Marks</th>
                  <th className="px-5 py-3">Visibility</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {exams.map((ex) => (
                  <tr key={ex.id} className="hover:bg-ink-50/60">
                    <td className="px-5 py-3">
                      <p className="font-medium text-ink-900">{ex.title}</p>
                      <p className="text-xs text-ink-500">{ex.exam_code || '—'}</p>
                    </td>
                    <td className="px-5 py-3 text-ink-700">{ex.subjects?.name || '—'}</td>
                    <td className="px-5 py-3 font-medium text-ink-900">{ex.total_marks}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          ex.is_published
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {ex.is_published ? 'Published' : 'Draft'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => togglePublish(ex)}
                          className="btn-secondary px-2.5 py-1 text-xs"
                        >
                          {ex.is_published ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" /> Unpublish
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" /> Publish
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(ex.id)}
                          className="btn-danger px-2 py-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
