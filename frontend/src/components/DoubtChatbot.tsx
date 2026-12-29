import React, { useEffect, useState } from 'react';
import { MessageSquareText, Send, ShieldAlert, X } from 'lucide-react';
import { backendApi } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import type { Subject } from '../types';

interface ChatBubble {
  id: string;
  role: 'user' | 'assistant';
  message: string;
  source_type?: 'textbook' | 'llm' | 'hybrid';
  source_label?: string;
}

const DoraMiniAvatar: React.FC<{ className?: string }> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
    <circle cx="32" cy="32" r="30" fill="#fde68a" />
    {/* Bob hair */}
    <path d="M12 31C12 16 20 10 32 10s20 6 20 21c0 7-3 12-5 14-1-8-3-12-3-12H20s-2 4-3 12c-2-2-5-7-5-14z" fill="#451a03" />
    {/* Face */}
    <circle cx="32" cy="31" r="14" fill="#f6c79c" />
    {/* Bangs */}
    <path d="M18 26c3-7 8-10 14-10s11 3 14 10c-4-2-9-3-14-3s-10 1-14 3z" fill="#451a03" />
    {/* Eyes */}
    <circle cx="26.5" cy="30" r="3.2" fill="#1f2937" />
    <circle cx="37.5" cy="30" r="3.2" fill="#1f2937" />
    <circle cx="27.5" cy="29" r="1" fill="#ffffff" />
    <circle cx="38.5" cy="29" r="1" fill="#ffffff" />
    {/* Rosy cheeks */}
    <ellipse cx="22.5" cy="34.5" rx="2.3" ry="1.4" fill="#fda4af" opacity="0.8" />
    <ellipse cx="41.5" cy="34.5" rx="2.3" ry="1.4" fill="#fda4af" opacity="0.8" />
    {/* Smile */}
    <path d="M27.5 36.5c2.2 2.4 6.8 2.4 9 0" fill="none" stroke="#7c2d12" strokeWidth="2" strokeLinecap="round" />
    {/* Pink t-shirt collar */}
    <path d="M19 47c4-3 8-4 13-4s9 1 13 4c-3 5-8 8-13 8s-10-3-13-8z" fill="#ec4899" />
  </svg>
);

export const DoubtChatbot: React.FC = () => {
  const { user, configured } = useAuth();
  const [open, setOpen] = useState(false);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectId, setSubjectId] = useState<string>('');
  const [semester, setSemester] = useState<string>('');
  const [mode, setMode] = useState<'explain' | 'answer' | 'revision' | 'questions'>('explain');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !supabase || !user) return;
    supabase
      .from('subjects')
      .select('*')
      .order('name')
      .then(({ data }) => setSubjects((data as Subject[]) || []));

    supabase
      .from('doubt_chat_messages')
      .select('id, role, message')
      .eq('student_id', user.id)
      .order('created_at', { ascending: true })
      .limit(30)
      .then(({ data }) => {
        if (data) setMessages(data as ChatBubble[]);
      });
  }, [open, user]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setError(null);
    setSending(true);
    const tempId = `local-${Date.now()}`;
    setMessages((prev) => [...prev, { id: tempId, role: 'user', message: trimmed }]);
    setInput('');

    try {
      const res = await backendApi.askStudyAssistant({
        message: trimmed,
        subject_id: subjectId || null,
        semester: semester || null,
        mode,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `reply-${Date.now()}`,
          role: 'assistant',
          message: res.reply,
          source_type: res.source_type,
          source_label: res.source_label,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach doubt-solving chatbot.');
    } finally {
      setSending(false);
    }
  };

  if (!configured || !user) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-600 to-cyan-500 px-3.5 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-105"
      >
        <DoraMiniAvatar className="h-7 w-7 rounded-full ring-2 ring-white/80" />
        Doubt Solver
      </button>

      {open && (
        <div className="fixed bottom-5 right-5 z-50 flex h-[540px] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-violet-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-violet-200/70 bg-gradient-to-r from-violet-600 to-cyan-500 px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <DoraMiniAvatar className="h-9 w-9 shrink-0 rounded-full ring-2 ring-white/90" />
              <div>
                <h3 className="text-sm font-semibold leading-tight">Doubt Solver</h3>
                <p className="text-[11px] font-medium text-white/90">
                  Ask for confusion → clarity
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-1.5 border-b border-ink-100 px-3 py-2">
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="input-field py-1.5 text-xs"
            >
              <option value="">All subjects (general textbook help)</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                placeholder="Semester (optional)"
                className="input-field py-1 text-[11px]"
              />
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'explain' | 'answer' | 'revision' | 'questions')}
                className="input-field py-1 text-[11px]"
              >
                <option value="explain">Explain</option>
                <option value="answer">Exam Answer</option>
                <option value="revision">Revision Notes</option>
                <option value="questions">Imp. Questions</option>
              </select>
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-ink-50 p-3">
            {messages.length === 0 && (
              <p className="rounded-lg border border-dashed border-violet-200 bg-white p-3 text-xs text-ink-500">
                Hi! I&apos;m ready to help—ask any concept question for clarity ✨
              </p>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[88%] whitespace-pre-wrap rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-auto bg-ink-900 text-white'
                    : 'border border-ink-200 bg-white text-ink-800'
                }`}
              >
                {m.source_label && (
                  <div className="mb-1 inline-block rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-600">
                    {m.source_type === 'textbook'
                      ? 'Textbook'
                      : m.source_type === 'hybrid'
                        ? 'Textbook + LLM'
                        : 'External LLM'}
                  </div>
                )}
                <div>{m.message}</div>
              </div>
            ))}
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
          </div>

          <form onSubmit={handleSend} className="flex gap-2 border-t border-ink-200 bg-white p-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a conceptual doubt..."
              className="input-field text-xs"
              disabled={sending}
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="btn-primary px-3"
              aria-label="Send message"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
