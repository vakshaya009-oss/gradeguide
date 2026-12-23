import React, { useEffect, useState } from 'react';
import { Eye, FileUp, FolderPlus, Play, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { backendApi } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { ExtractionStatusBadge } from '../../components/StatusBadge';
import type { Chapter, Subject, Textbook, TextbookPage, Topic } from '../../types';

export const AdminTextbooksPage: React.FC = () => {
  const { user, configured } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [textbooks, setTextbooks] = useState<Textbook[]>([]);

  // Forms
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectCode, setNewSubjectCode] = useState('');

  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [newChapterNum, setNewChapterNum] = useState('1');
  const [newChapterTitle, setNewChapterTitle] = useState('');

  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [newTopicTitle, setNewTopicTitle] = useState('');

  // Upload Textbook
  const [tbTitle, setTbTitle] = useState('');
  const [tbAuthor, setTbAuthor] = useState('');
  const [tbEdition, setTbEdition] = useState('');
  const [tbTopicId, setTbTopicId] = useState('');
  const [tbFile, setTbFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Extraction preview modal
  const [previewTb, setPreviewTb] = useState<Textbook | null>(null);
  const [previewPages, setPreviewPages] = useState<TextbookPage[]>([]);
  const [extractingId, setExtractingId] = useState<string | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    if (!supabase) return;
    const [{ data: subj }, { data: ch }, { data: tp }, { data: tbs }] = await Promise.all([
      supabase.from('subjects').select('*').order('name'),
      supabase.from('chapters').select('*').order('chapter_number'),
      supabase.from('topics').select('*').order('order_index'),
      supabase
        .from('textbooks')
        .select('*, subjects(name), chapters(chapter_number, title), topics(title)')
        .order('created_at', { ascending: false }),
    ]);
    setSubjects((subj as Subject[]) || []);
    setChapters((ch as Chapter[]) || []);
    setTopics((tp as Topic[]) || []);
    setTextbooks((tbs as Textbook[]) || []);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredChapters = chapters.filter((c) => c.subject_id === selectedSubjectId);
  const filteredTopics = topics.filter((t) => t.chapter_id === selectedChapterId);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !newSubjectName.trim()) return;
    setError(null);
    const { error: err } = await supabase.from('subjects').insert({
      name: newSubjectName.trim(),
      code: newSubjectCode.trim() || null,
      created_by: user?.id ?? null,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setNewSubjectName('');
    setNewSubjectCode('');
    setStatusMsg('Subject created.');
    await loadAll();
  };

  const handleCreateChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !selectedSubjectId || !newChapterTitle.trim()) return;
    setError(null);
    const { error: err } = await supabase.from('chapters').insert({
      subject_id: selectedSubjectId,
      chapter_number: Number(newChapterNum) || 1,
      title: newChapterTitle.trim(),
    });
    if (err) {
      setError(err.message);
      return;
    }
    setNewChapterTitle('');
    setNewChapterNum(String((Number(newChapterNum) || 1) + 1));
    setStatusMsg('Chapter added.');
    await loadAll();
  };

  const handleCreateTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !selectedChapterId || !newTopicTitle.trim()) return;
    setError(null);
    const { error: err } = await supabase.from('topics').insert({
      chapter_id: selectedChapterId,
      title: newTopicTitle.trim(),
      order_index: filteredTopics.length,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setNewTopicTitle('');
    setStatusMsg('Topic added.');
    await loadAll();
  };

  const handleUploadTextbook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !selectedSubjectId || !tbTitle.trim() || !tbFile) {
      setError('Select a subject, enter a textbook title, and choose a PDF file.');
      return;
    }
    setUploading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const safeName = tbFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${selectedSubjectId}/${Date.now()}_${safeName}`;
      const { error: uploadErr } = await supabase.storage
        .from('textbooks')
        .upload(storagePath, tbFile, { contentType: 'application/pdf', upsert: false });
      if (uploadErr) throw uploadErr;

      const { error: insertErr } = await supabase.from('textbooks').insert({
        subject_id: selectedSubjectId,
        chapter_id: selectedChapterId || null,
        topic_id: tbTopicId || null,
        title: tbTitle.trim(),
        author: tbAuthor.trim() || null,
        edition: tbEdition.trim() || null,
        storage_path: storagePath,
        file_name: tbFile.name,
        file_size_bytes: tbFile.size,
        extraction_status: 'pending',
        uploaded_by: user?.id ?? null,
      });
      if (insertErr) throw insertErr;

      setTbTitle('');
      setTbAuthor('');
      setTbEdition('');
      setTbFile(null);
      setStatusMsg('Textbook PDF uploaded to Supabase Storage. Click "Extract Content" to index pages.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Textbook upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleExtract = async (tb: Textbook) => {
    setExtractingId(tb.id);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await backendApi.extractTextbook(tb.id);
      setStatusMsg(`Extracted ${res.total_pages} pages from "${tb.title}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Extraction failed.');
      await loadAll();
    } finally {
      setExtractingId(null);
    }
  };

  const handleViewExtracted = async (tb: Textbook) => {
    if (!supabase) return;
    setPreviewTb(tb);
    const { data } = await supabase
      .from('textbook_pages')
      .select('*')
      .eq('textbook_id', tb.id)
      .order('page_number')
      .limit(50);
    setPreviewPages((data as TextbookPage[]) || []);
  };

  const handleDeleteTextbook = async (tb: Textbook) => {
    if (!supabase) return;
    await supabase.storage.from('textbooks').remove([tb.storage_path]);
    await supabase.from('textbooks').delete().eq('id', tb.id);
    await loadAll();
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}

      {/* Hierarchy Builders */}
      <div className="grid gap-4 lg:grid-cols-3">
        <form onSubmit={handleCreateSubject} className="card space-y-3 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
            <FolderPlus className="h-4 w-4 text-ink-600" /> 1. Add Subject
          </h2>
          <input
            type="text"
            placeholder="Subject name (e.g., Biology)"
            value={newSubjectName}
            onChange={(e) => setNewSubjectName(e.target.value)}
            className="input-field"
            disabled={!configured}
          />
          <input
            type="text"
            placeholder="Code (optional, e.g., BIO-10)"
            value={newSubjectCode}
            onChange={(e) => setNewSubjectCode(e.target.value)}
            className="input-field"
            disabled={!configured}
          />
          <button type="submit" disabled={!configured} className="btn-secondary w-full">
            Create Subject
          </button>
        </form>

        <form onSubmit={handleCreateChapter} className="card space-y-3 p-4">
          <h2 className="text-sm font-semibold text-ink-900">2. Add Chapter</h2>
          <select
            value={selectedSubjectId}
            onChange={(e) => {
              setSelectedSubjectId(e.target.value);
              setSelectedChapterId('');
            }}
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
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              value={newChapterNum}
              onChange={(e) => setNewChapterNum(e.target.value)}
              className="input-field w-20"
              placeholder="#"
              disabled={!configured}
            />
            <input
              type="text"
              placeholder="Chapter title"
              value={newChapterTitle}
              onChange={(e) => setNewChapterTitle(e.target.value)}
              className="input-field"
              disabled={!configured}
            />
          </div>
          <button
            type="submit"
            disabled={!configured || !selectedSubjectId}
            className="btn-secondary w-full"
          >
            Add Chapter
          </button>
        </form>

        <form onSubmit={handleCreateTopic} className="card space-y-3 p-4">
          <h2 className="text-sm font-semibold text-ink-900">3. Add Topic</h2>
          <select
            value={selectedChapterId}
            onChange={(e) => setSelectedChapterId(e.target.value)}
            className="input-field"
            disabled={!configured || !selectedSubjectId}
          >
            <option value="">Select chapter...</option>
            {filteredChapters.map((c) => (
              <option key={c.id} value={c.id}>
                Ch {c.chapter_number}: {c.title}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Topic title"
            value={newTopicTitle}
            onChange={(e) => setNewTopicTitle(e.target.value)}
            className="input-field"
            disabled={!configured}
          />
          <button
            type="submit"
            disabled={!configured || !selectedChapterId}
            className="btn-secondary w-full"
          >
            Add Topic
          </button>
        </form>
      </div>

      {/* Upload PDF Textbook */}
      <form onSubmit={handleUploadTextbook} className="card space-y-4 p-5">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink-900">
          <FileUp className="h-5 w-5 text-ink-600" /> Upload Subject Textbook (PDF)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="label-text">Subject</label>
            <select
              value={selectedSubjectId}
              onChange={(e) => {
                setSelectedSubjectId(e.target.value);
                setSelectedChapterId('');
                setTbTopicId('');
              }}
              className="input-field"
              required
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
            <label className="label-text">Chapter (optional)</label>
            <select
              value={selectedChapterId}
              onChange={(e) => {
                setSelectedChapterId(e.target.value);
                setTbTopicId('');
              }}
              className="input-field"
              disabled={!configured || !selectedSubjectId}
            >
              <option value="">Whole textbook</option>
              {filteredChapters.map((c) => (
                <option key={c.id} value={c.id}>
                  Ch {c.chapter_number}: {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-text">Topic (optional)</label>
            <select
              value={tbTopicId}
              onChange={(e) => setTbTopicId(e.target.value)}
              className="input-field"
              disabled={!configured || !selectedChapterId}
            >
              <option value="">All topics in chapter</option>
              {filteredTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-text">Textbook Title</label>
            <input
              type="text"
              required
              value={tbTitle}
              onChange={(e) => setTbTitle(e.target.value)}
              placeholder="e.g., NCERT Science Class 10"
              className="input-field"
              disabled={!configured}
            />
          </div>
          <div>
            <label className="label-text">Author / Publisher</label>
            <input
              type="text"
              value={tbAuthor}
              onChange={(e) => setTbAuthor(e.target.value)}
              placeholder="Optional"
              className="input-field"
              disabled={!configured}
            />
          </div>
          <div>
            <label className="label-text">Edition</label>
            <input
              type="text"
              value={tbEdition}
              onChange={(e) => setTbEdition(e.target.value)}
              placeholder="e.g., 2026 Revised"
              className="input-field"
              disabled={!configured}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <input
            type="file"
            accept="application/pdf"
            onChange={(e) => setTbFile(e.target.files?.[0] || null)}
            className="text-sm text-ink-600 file:mr-3 file:rounded-lg file:border-0 file:bg-ink-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink-800 hover:file:bg-ink-200"
            disabled={!configured}
          />
          <button type="submit" disabled={uploading || !configured} className="btn-primary">
            <FileUp className="h-4 w-4" />
            {uploading ? 'Uploading PDF...' : 'Upload Textbook PDF'}
          </button>
        </div>
      </form>

      {/* Textbooks Table */}
      <div className="card overflow-hidden">
        <div className="border-b border-ink-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-ink-900">Uploaded Textbooks</h2>
        </div>
        {textbooks.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-500">
            No textbooks uploaded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50 text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-5 py-3">Title</th>
                  <th className="px-5 py-3">Subject / Chapter</th>
                  <th className="px-5 py-3">Pages</th>
                  <th className="px-5 py-3">Extraction</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {textbooks.map((tb) => (
                  <tr key={tb.id} className="hover:bg-ink-50/60">
                    <td className="px-5 py-3">
                      <p className="font-medium text-ink-900">{tb.title}</p>
                      <p className="text-xs text-ink-500">{tb.file_name}</p>
                    </td>
                    <td className="px-5 py-3 text-ink-700">
                      {tb.subjects?.name || '—'}
                      {tb.chapters ? ` · Ch ${tb.chapters.chapter_number}: ${tb.chapters.title}` : ''}
                    </td>
                    <td className="px-5 py-3 text-ink-600">{tb.total_pages ?? '—'}</td>
                    <td className="px-5 py-3">
                      <ExtractionStatusBadge status={tb.extraction_status} />
                      {tb.extraction_error && (
                        <p className="mt-1 max-w-xs truncate text-[11px] text-red-600">
                          {tb.extraction_error}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleExtract(tb)}
                          disabled={extractingId === tb.id}
                          className="btn-secondary px-2.5 py-1 text-xs"
                        >
                          <Play className="h-3.5 w-3.5" />
                          {extractingId === tb.id ? 'Extracting...' : 'Extract Content'}
                        </button>
                        {tb.extraction_status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => handleViewExtracted(tb)}
                            className="btn-secondary px-2.5 py-1 text-xs"
                          >
                            <Eye className="h-3.5 w-3.5" /> View Text
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteTextbook(tb)}
                          className="btn-danger px-2 py-1"
                          title="Delete textbook"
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

      {/* Extracted Content Modal */}
      {previewTb && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/75 p-4">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
              <div>
                <h3 className="text-base font-semibold text-ink-900">
                  Extracted Content: {previewTb.title}
                </h3>
                <p className="text-xs text-ink-500">Showing up to first 50 extracted pages</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTb(null)}
                className="rounded-lg p-1.5 hover:bg-ink-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto bg-ink-50 p-5">
              {previewPages.length === 0 ? (
                <p className="text-sm text-ink-500">No extracted pages found.</p>
              ) : (
                previewPages.map((p) => (
                  <div key={p.id} className="rounded-xl border border-ink-200 bg-white p-4">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink-900">
                        Page {p.page_number}
                        {p.detected_heading ? ` · ${p.detected_heading}` : ''}
                      </span>
                      <span className="text-ink-500">{p.word_count} words</span>
                    </div>
                    <p className="whitespace-pre-wrap font-serif text-xs leading-relaxed text-ink-700">
                      {p.content || '(Empty / scanned image page — no embedded text)'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
