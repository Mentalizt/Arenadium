import React from 'react';
import { MatchSettings } from '../game/soloMatch';

interface MatchSettingsPanelProps {
  settings: MatchSettings;
  onChange?: (next: MatchSettings) => void;
  readOnly?: boolean;
  seaMode?: 'water' | 'lava';
  onToggleSeaMode?: () => void;
}

export const MatchSettingsPanel: React.FC<MatchSettingsPanelProps> = ({
  settings,
  onChange,
  readOnly = false,
  seaMode,
  onToggleSeaMode,
}) => {
  const updateField = (key: keyof MatchSettings, val: number) => {
    if (readOnly || !onChange) return;
    onChange({ ...settings, [key]: val });
  };

  return (
    <div
      data-testid="match-settings-panel"
      className="flex flex-col gap-1.5 text-slate-100"
    >
      <div>
        <div className="flex items-center justify-between text-[10.5px] mb-0.5">
          <span className="text-slate-300 font-medium">Round Duration</span>
          <span
            data-testid="setting-turn-duration-val"
            className="font-mono-num font-bold text-sky-300"
          >
            {settings.turnDurationSec}s
          </span>
        </div>
        <input
          type="range"
          data-testid="setting-turn-duration"
          aria-label="Round Duration"
          min={10}
          max={90}
          step={5}
          disabled={readOnly}
          value={settings.turnDurationSec}
          onChange={(e) => updateField('turnDurationSec', Number(e.target.value))}
          className={`w-full accent-sky-400 ${readOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
        />
      </div>

      <div>
        <div className="flex items-center justify-between text-[10.5px] mb-0.5">
          <span className="text-slate-300 font-medium">Draft Time</span>
          <span
            data-testid="setting-draft-sec-val"
            className="font-mono-num font-bold text-sky-300"
          >
            {settings.draftPickSec}s
          </span>
        </div>
        <input
          type="range"
          data-testid="setting-draft-sec"
          aria-label="Draft Time"
          min={10}
          max={30}
          step={5}
          disabled={readOnly}
          value={settings.draftPickSec}
          onChange={(e) => updateField('draftPickSec', Number(e.target.value))}
          className={`w-full accent-sky-400 ${readOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
        />
      </div>

      <div>
        <div className="flex items-center justify-between text-[10.5px] mb-0.5">
          <span className="text-slate-300 font-medium">Target Score</span>
          <span
            data-testid="setting-target-score-val"
            className="font-mono-num font-bold text-amber-300"
          >
            {settings.targetScore}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              disabled={readOnly}
              data-testid={`setting-score-${n}`}
              onClick={() => updateField('targetScore', n)}
              className={`py-0.5 rounded-md border font-mono-num text-[11px] font-bold transition-colors ${
                settings.targetScore === n
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:text-white'
              } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-[10.5px] mb-0.5">
          <span className="text-slate-300 font-medium">Lives per Round</span>
          <span
            data-testid="setting-max-deaths-val"
            className="font-mono-num font-bold text-rose-300"
          >
            {settings.maxDeathsPerTurn}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              disabled={readOnly}
              data-testid={`setting-deaths-${n}`}
              onClick={() => updateField('maxDeathsPerTurn', n)}
              className={`py-0.5 rounded-md border font-mono-num text-[11px] font-bold transition-colors ${
                settings.maxDeathsPerTurn === n
                  ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                  : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:text-white'
              } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {seaMode && onToggleSeaMode && (
        <div className="pt-1 border-t border-slate-800 flex items-center justify-between">
          <span className="text-[10.5px] text-slate-300 font-medium">Arena Sea</span>
          <button
            type="button"
            disabled={readOnly}
            data-testid="lobby-sea-toggle-btn"
            onClick={onToggleSeaMode}
            className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold transition-colors ${
              seaMode === 'lava'
                ? 'border-orange-500/60 text-orange-300 bg-orange-950/30'
                : 'border-cyan-500/50 text-cyan-200 bg-cyan-950/30'
            } ${readOnly ? 'opacity-70 cursor-default' : 'cursor-pointer'}`}
          >
            {seaMode === 'lava' ? 'Lava' : 'Water'}
          </button>
        </div>
      )}
    </div>
  );
};
