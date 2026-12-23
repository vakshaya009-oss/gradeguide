import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { BookOpen, ClipboardCheck, FileText, LayoutDashboard, Scale, Users } from 'lucide-react';

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
    isActive
      ? 'bg-ink-900 text-white shadow-sm'
      : 'text-ink-600 hover:bg-ink-200/70 hover:text-ink-900'
  }`;

export const AdminLayout: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Admin Console</h1>
        <p className="mt-1 text-sm text-ink-500">
          Manage students, textbooks, examinations, deterministic rubrics, and manual review flags.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl border border-ink-200 bg-white p-1.5 shadow-sm">
        <NavLink to="/admin" end className={tabClass}>
          <LayoutDashboard className="h-4 w-4" /> Dashboard
        </NavLink>
        <NavLink to="/admin/students" className={tabClass}>
          <Users className="h-4 w-4" /> Students
        </NavLink>
        <NavLink to="/admin/textbooks" className={tabClass}>
          <BookOpen className="h-4 w-4" /> Textbooks
        </NavLink>
        <NavLink to="/admin/exams" className={tabClass}>
          <FileText className="h-4 w-4" /> Examinations
        </NavLink>
        <NavLink to="/admin/rubrics" className={tabClass}>
          <Scale className="h-4 w-4" /> Rubrics & Answers
        </NavLink>
        <NavLink to="/admin/review" className={tabClass}>
          <ClipboardCheck className="h-4 w-4" /> Review Queue
        </NavLink>
      </div>

      <Outlet />
    </div>
  );
};
