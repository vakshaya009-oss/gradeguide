import React, { useEffect, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { Profile } from '../../types';

export const AdminStudentsPage: React.FC = () => {
  const [students, setStudents] = useState<Profile[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: fetchErr } = await supabase!
          .from('profiles')
          .select('*')
          .eq('role', 'student')
          .order('created_at', { ascending: false });
        if (fetchErr) throw fetchErr;
        if (!cancelled) {
          setStudents((data as Profile[]) || []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load students.');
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

  const filtered = students.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (s.full_name || '').toLowerCase().includes(q) ||
      (s.email || '').toLowerCase().includes(q) ||
      (s.student_id_code || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <Users className="h-4 w-4 text-ink-600" />
          Student Directory ({students.length})
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or ID..."
            className="input-field pl-9"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-ink-500">Loading students...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-ink-500">
            No matching student accounts found in Supabase.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50 text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Email</th>
                  <th className="px-5 py-3">Student ID</th>
                  <th className="px-5 py-3">Grade / Class</th>
                  <th className="px-5 py-3">Institution</th>
                  <th className="px-5 py-3">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-ink-50/60">
                    <td className="px-5 py-3 font-medium text-ink-900">
                      {s.full_name || '—'}
                    </td>
                    <td className="px-5 py-3 text-ink-600">{s.email}</td>
                    <td className="px-5 py-3 font-mono text-xs text-ink-700">
                      {s.student_id_code || '—'}
                    </td>
                    <td className="px-5 py-3 text-ink-700">{s.grade_level || '—'}</td>
                    <td className="px-5 py-3 text-ink-700">{s.institution || '—'}</td>
                    <td className="px-5 py-3 text-ink-500">
                      {new Date(s.created_at).toLocaleDateString()}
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
