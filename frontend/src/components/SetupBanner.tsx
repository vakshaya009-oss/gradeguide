import React from 'react';
import { AlertTriangle, Database, Server } from 'lucide-react';
import { API_BASE_URL, isSupabaseConfigured } from '../lib/config';

export const SetupBanner: React.FC = () => {
  if (isSupabaseConfigured) return null;

  return (
    <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="space-y-1.5">
          <p className="font-semibold">Supabase Connection Required</p>
          <p className="text-amber-900">
            This application does not generate fake evaluation data. To connect all modules, copy{' '}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
              frontend/.env.example
            </code>{' '}
            to{' '}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
              frontend/.env
            </code>{' '}
            with your real Supabase URL and anon key, run{' '}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
              supabase/schema.sql
            </code>
            , and start the Python FastAPI backend at{' '}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
              {API_BASE_URL}
            </code>
            .
          </p>
          <div className="flex flex-wrap gap-4 pt-1 text-xs font-medium text-amber-800">
            <span className="inline-flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5" /> Supabase: Not configured
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5" /> Python Engine API: {API_BASE_URL}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
