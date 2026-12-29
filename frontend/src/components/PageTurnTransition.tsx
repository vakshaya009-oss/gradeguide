import React, { useEffect } from 'react';
import { BookOpen } from 'lucide-react';

interface PageTurnTransitionProps {
  active: boolean;
  subjectName: string;
  soundEnabled: boolean;
  reducedMotion: boolean;
  onComplete: () => void;
}

/** Play a soft, realistic multi-stage book page-turn rustle using the Web Audio API. */
export function playPageTurnSound() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const duration = 1.65;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Two gentle waves mimicking lifting a page and smoothing it down
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
      const lift = Math.exp(-Math.pow((t - 0.25) / 0.18, 2));
      const settle = Math.exp(-Math.pow((t - 0.68) / 0.2, 2)) * 0.75;
      const envelope = lift + settle;
      data[i] = (Math.random() * 2 - 1) * envelope * 0.24;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, ctx.currentTime);
    filter.frequency.linearRampToValueAtTime(2200, ctx.currentTime + 0.45);
    filter.frequency.linearRampToValueAtTime(1400, ctx.currentTime + 1.05);
    filter.frequency.exponentialRampToValueAtTime(2600, ctx.currentTime + duration);
    filter.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.32, ctx.currentTime + 0.14);
    gain.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 1.15);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
    noise.stop(ctx.currentTime + duration);
    window.setTimeout(() => ctx.close().catch(() => {}), 1850);
  } catch {
    // Ignore audio errors caused by browser autoplay restrictions
  }
}

export const PageTurnTransition: React.FC<PageTurnTransitionProps> = ({
  active,
  subjectName,
  soundEnabled,
  reducedMotion,
  onComplete,
}) => {
  useEffect(() => {
    if (!active) return;

    const systemReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (soundEnabled && !reducedMotion) {
      playPageTurnSound();
    }

    const delay = reducedMotion || systemReduced ? 180 : 1400;
    const timer = window.setTimeout(onComplete, delay);
    return () => window.clearTimeout(timer);
  }, [active, soundEnabled, reducedMotion, onComplete]);

  if (!active) return null;

  const systemReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || systemReduced) {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-violet-50/90 backdrop-blur-sm">
        <div className="flex items-center gap-3 rounded-2xl border border-violet-200 bg-white px-6 py-4 shadow-xl">
          <BookOpen className="h-5 w-5 text-violet-600" />
          <span className="text-base font-semibold text-ink-900">Opening {subjectName}…</span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="am-page-turn-overlay pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-gradient-to-br from-violet-950/35 via-indigo-950/25 to-cyan-950/30 backdrop-blur-[2px]"
      aria-hidden="true"
    >
      <div className="relative flex h-[78vh] w-[92vw] max-w-4xl overflow-hidden rounded-2xl border border-violet-200/80 bg-[#fffdf9] shadow-2xl">
        {/* Left page (revealed under the turning leaf) */}
        <div className="flex w-1/2 flex-col items-center justify-center border-r border-violet-200/60 bg-gradient-to-r from-[#f6f1e7] to-[#fffdf9] p-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-cyan-500 text-white shadow-lg">
            <BookOpen className="h-6 w-6" />
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-violet-600">
            AcadMetrics
          </p>
          <p className="mt-1 font-serif text-lg font-medium text-ink-700">Switching Subject</p>
        </div>

        {/* Right base page showing the newly selected subject */}
        <div className="flex w-1/2 flex-col items-center justify-center bg-gradient-to-l from-[#f6f1e7] to-[#fffdf9] p-8 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-700">
            Now Studying
          </p>
          <h3 className="mt-2 font-serif text-2xl font-semibold text-ink-900 sm:text-3xl">
            {subjectName}
          </h3>
        </div>

        {/* Turning 3D book leaf */}
        <div className="am-page-turn-leaf absolute right-0 top-0 h-full w-1/2 border-l border-violet-200/80 bg-gradient-to-r from-[#f4efe4] via-[#fffdf8] to-[#f8f5ef]">
          <div className="flex h-full flex-col items-center justify-center p-8 text-center opacity-70">
            <div className="h-2 w-24 rounded-full bg-violet-200/70" />
            <div className="mt-3 h-2 w-32 rounded-full bg-violet-100" />
            <div className="mt-2 h-2 w-28 rounded-full bg-violet-100" />
          </div>
        </div>
      </div>
    </div>
  );
};
