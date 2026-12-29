import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpenCheck, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SetupBanner } from '../components/SetupBanner';
import type { UserRole } from '../types';

export const AuthPage: React.FC = () => {
  const { signIn, signUp, configured } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await signIn(email, password);
        navigate('/');
      } else {
        const msg = await signUp({ email, password, fullName, role });
        if (msg) {
          setInfo(msg);
        } else {
          navigate('/');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-50 p-4">
      <div className="w-full max-w-md">
        <SetupBanner />

        <div className="card p-7">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 via-indigo-600 to-cyan-500 text-white shadow-md shadow-violet-500/30">
              <BookOpenCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-ink-900">AcadMetrics</h1>
              <p className="text-xs text-ink-500">
                Textbook-Based Rule-Driven Answer Evaluation
              </p>
            </div>
          </div>

          <div className="mb-5 grid grid-cols-2 rounded-lg bg-ink-100 p-1 text-sm font-medium">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`rounded-md py-1.5 transition ${
                mode === 'login' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`rounded-md py-1.5 transition ${
                mode === 'signup' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label className="label-text">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g., Ananya Sharma"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-text">Account Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="input-field"
                  >
                    <option value="student">Student</option>
                    <option value="admin">Admin / Examiner</option>
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="label-text">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@institution.edu"
                className="input-field"
              />
            </div>

            <div>
              <label className="label-text">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="input-field"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
            {info && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !configured}
              className="btn-primary w-full py-2.5"
            >
              {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div className="mt-5 flex items-start gap-2 rounded-lg bg-ink-50 p-3 text-xs text-ink-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              All examination scores are calculated deterministically from textbook rubrics. No LLM
              is ever used for grading.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
