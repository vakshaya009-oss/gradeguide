import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BookOpenCheck,
  LayoutDashboard,
  Upload,
  History,
  UserCircle,
  Shield,
  LogOut,
  LogIn,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SetupBanner } from './SetupBanner';
import { DoubtChatbot } from './DoubtChatbot';

const navItemClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
    isActive
      ? 'bg-ink-900 text-white shadow-sm'
      : 'text-ink-600 hover:bg-ink-100 hover:text-ink-900'
  }`;

export const Layout: React.FC = () => {
  const { user, profile, signOut, configured } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await signOut();
    navigate('/auth');
  };

  return (
    <div className="min-h-screen bg-ink-50">
      <div className="mx-auto flex min-h-screen max-w-[1440px]">
        {/* Sidebar */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-ink-200 bg-white p-4 lg:flex">
          <div className="mb-6 flex items-center gap-2.5 px-2 pt-1">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink-900 text-white">
              <BookOpenCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold leading-tight text-ink-900">GradeGuide</p>
              <p className="text-[11px] font-medium text-ink-500">Rule-Driven Evaluator</p>
            </div>
          </div>

          <nav className="flex-1 space-y-1">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-ink-400">
              Student
            </p>
            <NavLink to="/" end className={navItemClass}>
              <LayoutDashboard className="h-4 w-4" /> Dashboard
            </NavLink>
            <NavLink to="/submit" className={navItemClass}>
              <Upload className="h-4 w-4" /> Submit Answer Sheet
            </NavLink>
            <NavLink to="/quiz" className={navItemClass}>
              <Sparkles className="h-4 w-4" /> Smart MCQ Quiz
            </NavLink>
            <NavLink to="/history" className={navItemClass}>
              <History className="h-4 w-4" /> Evaluation History
            </NavLink>
            <NavLink to="/profile" className={navItemClass}>
              <UserCircle className="h-4 w-4" /> Profile
            </NavLink>

            {(profile?.role === 'admin' || !configured) && (
              <>
                <p className="px-3 pb-1 pt-5 text-[10px] font-bold uppercase tracking-wider text-ink-400">
                  Administration
                </p>
                <NavLink to="/admin" className={navItemClass}>
                  <Shield className="h-4 w-4" /> Admin Console
                </NavLink>
              </>
            )}
          </nav>

          <div className="border-t border-ink-200 pt-3">
            <div className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
              <span className="font-semibold">Zero-LLM Grading:</span> Marks are computed purely by
              deterministic Python textbook rules.
            </div>

            {user ? (
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink-900">
                    {profile?.full_name || user.email}
                  </p>
                  <p className="truncate text-[11px] capitalize text-ink-500">
                    {profile?.role || 'student'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign out"
                  className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 hover:text-ink-900"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <NavLink to="/auth" className="btn-secondary w-full">
                <LogIn className="h-4 w-4" /> Sign In
              </NavLink>
            )}
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Header */}
          <header className="sticky top-0 z-30 flex items-center justify-between border-b border-ink-200 bg-white px-4 py-3 lg:hidden">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="h-5 w-5 text-ink-900" />
              <span className="text-sm font-bold text-ink-900">GradeGuide</span>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium">
              <NavLink to="/">Dashboard</NavLink>
              <NavLink to="/submit">Submit</NavLink>
              <NavLink to="/quiz">Quiz</NavLink>
              <NavLink to="/history">History</NavLink>
              {(profile?.role === 'admin' || !configured) && (
                <NavLink to="/admin/textbooks">Admin</NavLink>
              )}
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <SetupBanner />
            <Outlet />
          </main>
        </div>
      </div>

      <DoubtChatbot />
    </div>
  );
};
