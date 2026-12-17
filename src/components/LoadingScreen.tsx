import React from 'react';

interface LoadingScreenProps {
  progress: number;
  statusLabel: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  progress,
  statusLabel,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      data-testid="loading-screen"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-slate-100 px-6"
    >
      <div className="w-full max-w-[360px] flex flex-col items-center text-center">
        <svg
          viewBox="0 0 64 64"
          className="w-16 h-16 mb-4 text-sky-400"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="8" y="16" width="48" height="32" rx="8" />
          <path d="M8 26h10v12H8" stroke="#ef4444" />
          <path d="M56 26H46v12h10" stroke="#3b82f6" />
          <circle cx="32" cy="32" r="6" />
        </svg>

        <h1 className="font-display text-3xl font-bold tracking-wider text-white">
          ARENADIUM
        </h1>

        <div className="w-full mt-6">
          <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden border border-slate-700/80">
            <div
              data-testid="loading-progress-bar"
              className="h-full bg-sky-400 transition-[width] duration-150 ease-out"
              style={{ width: `${clamped}%` }}
            />
          </div>

          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-300">
            <span>{statusLabel}</span>
            <span
              data-testid="loading-percent"
              className="font-mono-num font-bold text-sky-300"
            >
              {clamped}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
