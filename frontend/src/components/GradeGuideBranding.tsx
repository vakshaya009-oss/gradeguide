import React from 'react';
import { BookOpenCheck } from 'lucide-react';

const STEPS = ['Learn', 'Practice', 'Evaluate', 'Analyse', 'Improve'];

export const GradeGuideBranding: React.FC = () => {
  return (
    <div className="gg-fade-in fixed inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-br from-ink-900 via-slate-900 to-emerald-950 px-6 text-center text-white">
      <div className="gg-fade-up flex h-20 w-20 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40 shadow-2xl shadow-emerald-500/20 sm:h-24 sm:w-24">
        <BookOpenCheck className="h-10 w-10 sm:h-12 sm:w-12" />
      </div>

      <h1
        className="gg-fade-up mt-6 text-3xl font-extrabold tracking-[0.22em] text-white sm:text-5xl"
        style={{ animationDelay: '150ms' }}
      >
        ACADMETRICS
      </h1>
      <p
        className="gg-fade-up mt-2 text-sm font-semibold tracking-[0.18em] text-cyan-200 uppercase sm:text-base"
        style={{ animationDelay: '300ms' }}
      >
        Learn · Practice · Get Ready
      </p>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-sm font-medium text-emerald-100/90 sm:gap-3 sm:text-lg">
        {STEPS.map((word, index) => (
          <React.Fragment key={word}>
            <span
              className="gg-fade-up inline-block"
              style={{ animationDelay: `${450 + index * 280}ms` }}
            >
              {word}
            </span>
            {index < STEPS.length - 1 && (
              <span
                className="gg-fade-up inline-block text-emerald-400"
                style={{ animationDelay: `${520 + index * 280}ms` }}
              >
                →
              </span>
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};
