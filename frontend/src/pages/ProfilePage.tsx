import React, { useEffect, useState } from 'react';
import { Save, UserCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';

export const ProfilePage: React.FC = () => {
  const { user, profile, refreshProfile, configured } = useAuth();
  const [fullName, setFullName] = useState('');
  const [studentIdCode, setStudentIdCode] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [institution, setInstitution] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '');
      setStudentIdCode(profile.student_id_code || '');
      setGradeLevel(profile.grade_level || '');
      setInstitution(profile.institution || '');
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const { error: updateErr } = await supabase
        .from('profiles')
        .update({
          full_name: fullName.trim(),
          student_id_code: studentIdCode.trim() || null,
          grade_level: gradeLevel.trim() || null,
          institution: institution.trim() || null,
        })
        .eq('id', user.id);
      if (updateErr) throw updateErr;
      await refreshProfile();
      setMessage('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Student Profile</h1>
        <p className="mt-1 text-sm text-ink-500">
          Manage your identity and academic details stored in Supabase.
        </p>
      </div>

      <div className="card max-w-2xl p-6">
        <div className="mb-6 flex items-center gap-4 border-b border-ink-100 pb-5">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ink-100 text-ink-600">
            <UserCircle className="h-9 w-9" />
          </div>
          <div>
            <p className="text-base font-semibold text-ink-900">
              {profile?.full_name || 'Student Account'}
            </p>
            <p className="text-xs text-ink-500">{profile?.email || 'Not signed in'}</p>
            <span className="mt-1 inline-block rounded-full bg-ink-100 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-ink-700">
              Role: {profile?.role || 'student'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSave} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label-text">Full Name</label>
            <input
              type="text"
              className="input-field"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={!configured}
            />
          </div>
          <div>
            <label className="label-text">Roll / Student ID</label>
            <input
              type="text"
              className="input-field"
              value={studentIdCode}
              onChange={(e) => setStudentIdCode(e.target.value)}
              placeholder="e.g., STU-2026-041"
              disabled={!configured}
            />
          </div>
          <div>
            <label className="label-text">Grade / Class / Semester</label>
            <input
              type="text"
              className="input-field"
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              placeholder="e.g., Grade 10 / Sem 2"
              disabled={!configured}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label-text">School / University</label>
            <input
              type="text"
              className="input-field"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Institution name"
              disabled={!configured}
            />
          </div>

          {message && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 sm:col-span-2">
              {message}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 sm:col-span-2">
              {error}
            </div>
          )}

          <div className="sm:col-span-2">
            <button type="submit" disabled={saving || !configured} className="btn-primary">
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
