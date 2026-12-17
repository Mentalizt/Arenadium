import React, { useState } from 'react';
import { MatchSettings } from '../game/soloMatch';
import { MatchSettingsPanel } from './MatchSettingsPanel';

interface MainMenuProps {
  isFullscreen: boolean;
  matchSettings: MatchSettings;
  onChangeMatchSettings: (next: MatchSettings) => void;
  onStartSolo: () => void;
  onStartWatch: () => void;
  onStartSelfPlay: () => void;
  onOpenMulti: () => void;
  onStartTest: () => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  isFullscreen,
  matchSettings,
  onChangeMatchSettings,
  onStartSolo,
  onStartWatch,
  onStartSelfPlay,
  onOpenMulti,
  onStartTest,
  onOpenSettings,
  onToggleFullscreen,
}) => {
  const [sidePanelMode, setSidePanelMode] = useState<'solo' | 'watch' | null>(null);

  return (
    <div
      data-testid="main-menu"
      className="absolute inset-0 z-20 flex flex-col sm:flex-row items-center sm:items-center justify-center sm:justify-start p-4 md:p-8 gap-3 overflow-y-auto pointer-events-auto"
      style={{
        background:
          'linear-gradient(90deg, rgba(2, 6, 23, 0.84) 0%, rgba(2, 6, 23, 0.5) 45%, rgba(2, 6, 23, 0.14) 100%)',
      }}
    >
      {/* Top-Right Fullscreen Icon: exact 16px from edges, 1 unit (32px x 32px) */}
      <button
        type="button"
        data-testid="menu-fullscreen-btn"
        aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
        onClick={(e) => {
          e.currentTarget.blur();
          onToggleFullscreen();
        }}
        className="absolute top-[16px] right-[16px] w-[32px] h-[32px] flex items-center justify-center text-slate-100 hover:text-sky-300 active:scale-95 transition-transform cursor-pointer"
      >
        <svg
          viewBox="0 0 24 24"
          className="w-[28px] h-[28px]"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {isFullscreen ? (
            <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
          ) : (
            <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
          )}
        </svg>
      </button>

      {/* Compact Menu Card */}
      <div
        className="w-[214px] shrink-0 rounded-2xl border border-slate-700/80 p-3 shadow-2xl"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.92)' }}
      >
        <div className="flex items-center gap-2 mb-2.5">
          <svg
            viewBox="0 0 64 64"
            className="w-7 h-7 text-sky-400 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="8" y="16" width="48" height="32" rx="8" />
            <path d="M8 26h10v12H8" stroke="#ef4444" />
            <path d="M56 26H46v12h10" stroke="#3b82f6" />
            <circle cx="32" cy="32" r="6" />
          </svg>
          <h1 className="font-display text-xl font-bold tracking-wide text-white leading-none whitespace-nowrap">
            ARENADIUM
          </h1>
        </div>

        <nav aria-label="Main Menu" className="flex flex-col gap-1.5">
          <button
            type="button"
            data-testid="menu-solo-btn"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              setSidePanelMode((prev) => (prev === 'solo' ? null : 'solo'));
            }}
            className={`w-full py-2 px-3 rounded-xl font-display text-sm font-bold tracking-wide transition-all cursor-pointer ${
              sidePanelMode === 'solo'
                ? 'bg-sky-300 text-slate-950 ring-2 ring-sky-200/60'
                : 'bg-sky-400 hover:bg-sky-300 active:scale-[0.98] text-slate-950'
            }`}
          >
            Solo
          </button>

          <button
            type="button"
            data-testid="menu-multi-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              setSidePanelMode(null);
              onOpenMulti();
            }}
            className="w-full py-1.5 px-3 rounded-xl border border-indigo-400/50 bg-indigo-950/60 hover:border-indigo-300 hover:text-white active:scale-[0.98] text-indigo-100 font-display text-xs font-semibold tracking-wide transition-all cursor-pointer"
          >
            Multi
          </button>

          <button
            type="button"
            data-testid="menu-watch-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              setSidePanelMode((prev) => (prev === 'watch' ? null : 'watch'));
            }}
            className={`w-full py-1.5 px-3 rounded-xl border font-display text-xs font-semibold tracking-wide transition-all cursor-pointer ${
              sidePanelMode === 'watch'
                ? 'border-amber-300 bg-amber-500/25 text-amber-100 ring-2 ring-amber-300/40'
                : 'border-amber-400/50 bg-amber-950/40 hover:border-amber-300 hover:text-white active:scale-[0.98] text-amber-100'
            }`}
          >
            Watch
          </button>

          <button
            type="button"
            data-testid="menu-selfplay-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              setSidePanelMode(null);
              onStartSelfPlay();
            }}
            className="w-full py-1.5 px-3 rounded-xl border border-emerald-400/50 bg-emerald-950/45 hover:border-emerald-300 hover:text-white active:scale-[0.98] text-emerald-100 font-display text-xs font-semibold tracking-wide transition-all cursor-pointer"
          >
            Bot Training
          </button>

          <button
            type="button"
            data-testid="menu-test-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              setSidePanelMode(null);
              onStartTest();
            }}
            className="w-full py-1.5 px-3 rounded-xl border border-slate-700 bg-slate-900/90 hover:border-sky-400/70 hover:text-white active:scale-[0.98] text-slate-200 font-display text-xs font-semibold tracking-wide transition-all cursor-pointer"
          >
            Test
          </button>

          <button
            type="button"
            data-testid="menu-settings-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              setSidePanelMode(null);
              onOpenSettings();
            }}
            className="w-full py-1.5 px-3 rounded-xl border border-slate-700 bg-slate-900/90 hover:border-sky-400/70 hover:text-white active:scale-[0.98] text-slate-200 font-display text-xs font-semibold tracking-wide transition-all cursor-pointer"
          >
            Settings
          </button>
        </nav>

        <div className="mt-2 pt-2 border-t border-slate-800 text-[10px] text-slate-400 leading-snug">
          WASD · Left Click Dash · Right Click Sprint · Space Jump · Esc Settings
        </div>
      </div>

      {/* Side Panel: Opens beside the menu card for Solo or Watch (Bot vs Bot) match configuration */}
      {sidePanelMode !== null && (
        <div
          data-testid={sidePanelMode === 'watch' ? 'watch-side-panel' : 'solo-side-panel'}
          className={`w-[224px] max-h-[88vh] overflow-y-auto rounded-2xl border p-3 shadow-2xl flex flex-col gap-2 ${
            sidePanelMode === 'watch' ? 'border-amber-500/45' : 'border-sky-500/40'
          }`}
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.94)' }}
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <h2 className="font-display text-xs font-bold text-white">
              {sidePanelMode === 'watch' ? 'Bot vs Bot Settings' : 'Solo Match Settings'}
            </h2>
            <button
              type="button"
              aria-label="Close Side Settings"
              onClick={() => setSidePanelMode(null)}
              className="w-5 h-5 rounded-md text-slate-400 hover:text-white flex items-center justify-center cursor-pointer text-xs"
            >
              ✕
            </button>
          </div>

          <MatchSettingsPanel
            settings={matchSettings}
            onChange={onChangeMatchSettings}
          />

          <button
            type="button"
            data-testid={
              sidePanelMode === 'watch'
                ? 'watch-confirm-start-btn'
                : 'solo-confirm-start-btn'
            }
            onClick={() => {
              const mode = sidePanelMode;
              setSidePanelMode(null);
              if (mode === 'watch') {
                onStartWatch();
              } else {
                onStartSolo();
              }
            }}
            className={`w-full py-1.5 px-3 rounded-xl active:scale-[0.98] text-slate-950 font-display text-xs font-bold tracking-wide cursor-pointer ${
              sidePanelMode === 'watch'
                ? 'bg-amber-400 hover:bg-amber-300'
                : 'bg-emerald-400 hover:bg-emerald-300'
            }`}
          >
            {sidePanelMode === 'watch' ? 'Start Watching' : 'Start Match'}
          </button>
        </div>
      )}
    </div>
  );
};
