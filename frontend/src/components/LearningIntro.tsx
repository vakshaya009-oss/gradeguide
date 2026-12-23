import React from 'react';
import { BookOpen, Lightbulb, Sparkles } from 'lucide-react';

interface LearningIntroProps {
  onSkip?: () => void;
}

export const LearningIntro: React.FC<LearningIntroProps> = ({ onSkip }) => {
  return (
    <div className="gg-fade-in fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 px-6 text-white">
      {/* Subtle ambient background glows */}
      <div className="gg-pulse-glow pointer-events-none absolute -top-24 left-1/4 h-80 w-80 rounded-full bg-emerald-500/15 blur-3xl" />
      <div className="gg-pulse-glow pointer-events-none absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-sky-500/15 blur-3xl" />

      {/* Main animated SVG scene */}
      <div className="relative w-full max-w-md sm:max-w-lg">
        {/* Floating particles */}
        <span className="gg-float pointer-events-none absolute left-6 top-8 h-2 w-2 rounded-full bg-emerald-300/70" />
        <span className="gg-float-slow pointer-events-none absolute right-10 top-12 h-2.5 w-2.5 rounded-full bg-amber-300/70" />
        <span className="gg-float pointer-events-none absolute left-14 bottom-24 h-1.5 w-1.5 rounded-full bg-sky-300/70" />
        <span className="gg-float-slow pointer-events-none absolute right-16 bottom-28 h-2 w-2 rounded-full bg-emerald-200/60" />

        <svg
          viewBox="0 0 420 330"
          className="h-auto w-full drop-shadow-2xl"
          role="img"
          aria-label="Student studying a book with a growing knowledge bubble"
        >
          <defs>
            <radialGradient id="ggBubbleGrad" cx="50%" cy="45%" r="55%">
              <stop offset="0%" stopColor="#ecfdf5" stopOpacity="0.98" />
              <stop offset="60%" stopColor="#d1fae5" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#6ee7b7" stopOpacity="0.82" />
            </radialGradient>
            <linearGradient id="ggDeskGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
          </defs>

          {/* Thought bubble connector dots */}
          <circle cx="204" cy="184" r="4" fill="#a7f3d0" opacity="0.7" />
          <circle cx="208" cy="171" r="6.5" fill="#a7f3d0" opacity="0.85" />

          {/* Growing & brightening knowledge bubble */}
          <g className="gg-bubble-grow">
            <ellipse cx="210" cy="102" rx="112" ry="62" fill="url(#ggBubbleGrad)" />
            <ellipse
              cx="210"
              cy="102"
              rx="116"
              ry="66"
              fill="none"
              stroke="#a7f3d0"
              strokeOpacity="0.45"
              strokeWidth="2"
            />

            {/* Mathematical symbols inside the bubble */}
            <text x="132" y="88" fill="#065f46" fontSize="22" fontWeight="700" opacity="0.85">
              ∑
            </text>
            <text x="274" y="84" fill="#047857" fontSize="22" fontWeight="700" opacity="0.85">
              π
            </text>
            <text x="148" y="132" fill="#0f766e" fontSize="18" fontWeight="700" opacity="0.8">
              √x
            </text>
            <text x="258" y="134" fill="#065f46" fontSize="20" fontWeight="700" opacity="0.8">
              ∞
            </text>
            <text x="202" y="144" fill="#047857" fontSize="15" fontWeight="700" opacity="0.75">
              f(x)
            </text>
          </g>

          {/* Desk surface */}
          <rect x="44" y="254" width="332" height="14" rx="7" fill="url(#ggDeskGrad)" />
          <rect x="68" y="268" width="12" height="44" rx="4" fill="#1e293b" />
          <rect x="340" y="268" width="12" height="44" rx="4" fill="#1e293b" />

          {/* Stack of books on desk */}
          <rect x="66" y="242" width="54" height="12" rx="3" fill="#0ea5e9" />
          <rect x="70" y="232" width="46" height="10" rx="3" fill="#10b981" />

          {/* Student silhouette / figure */}
          {/* Shoulders */}
          <path
            d="M150 254 C150 218, 250 218, 250 254 Z"
            fill="#0f172a"
            stroke="#475569"
            strokeWidth="2"
          />
          {/* Head */}
          <circle cx="200" cy="204" r="21" fill="#fde68a" opacity="0.92" />
          {/* Hair arc */}
          <path d="M180 202 C180 182, 220 182, 220 202 C210 194, 190 194, 180 202 Z" fill="#1e293b" />

          {/* Open book on desk */}
          <g>
            {/* Book cover */}
            <path d="M142 250 Q171 236 200 246 Q229 236 258 250 L254 256 L146 256 Z" fill="#0f766e" />
            {/* Left page */}
            <path d="M148 248 Q174 234 200 244 L200 232 Q174 222 148 236 Z" fill="#f8fafc" />
            {/* Right page */}
            <path d="M200 244 Q226 234 252 248 L252 236 Q226 222 200 232 Z" fill="#f1f5f9" />
            {/* Turning page 1 */}
            <path
              className="gg-page-turn"
              d="M200 244 Q226 234 250 247 L250 235 Q226 222 200 232 Z"
              fill="#ffffff"
              stroke="#cbd5e1"
              strokeWidth="0.8"
            />
            {/* Turning page 2 */}
            <path
              className="gg-page-turn-delayed"
              d="M200 244 Q226 234 250 247 L250 235 Q226 222 200 232 Z"
              fill="#ecfdf5"
              stroke="#a7f3d0"
              strokeWidth="0.8"
            />
          </g>
        </svg>

        {/* Crisp Lucide icons overlaid inside the knowledge bubble */}
        <div className="pointer-events-none absolute inset-x-0 top-[14%] flex items-center justify-center gap-6">
          <BookOpen className="gg-float h-6 w-6 text-emerald-700" />
          <div className="gg-float-slow flex h-11 w-11 items-center justify-center rounded-full bg-amber-300/90 text-amber-950 shadow-lg shadow-amber-300/50">
            <Lightbulb className="h-6 w-6" />
          </div>
          <Sparkles className="gg-float h-6 w-6 text-emerald-700" />
        </div>
      </div>

      {/* Subtle caption */}
      <p className="gg-fade-up mt-4 text-center text-sm font-medium tracking-wide text-emerald-100/90 sm:text-base">
        Turning every study session into lasting mastery...
      </p>

      {/* Progress indicator (5s) */}
      <div className="mt-6 h-1 w-40 overflow-hidden rounded-full bg-white/15">
        <div className="h-full w-full origin-left animate-[gg-fade-in_5s_linear_forwards] rounded-full bg-emerald-400" />
      </div>

      {onSkip && (
        <button
          type="button"
          onClick={onSkip}
          className="mt-6 text-xs font-medium text-white/55 transition hover:text-white/90"
        >
          Skip intro
        </button>
      )}
    </div>
  );
};
