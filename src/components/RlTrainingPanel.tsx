import React, { useMemo, useState } from 'react';
import { type RlTrainingState } from '../game/rlPolicy';
import { summarizeRlProgress } from '../game/rlTrainer';

interface RlTrainingPanelProps {
  rlState: RlTrainingState;
  isAutoTraining: boolean;
  isBatchBusy: boolean;
  useTrainedInMatches: boolean;
  onTrainBatch: (count: number) => void;
  onToggleAutoTrain: () => void;
  onToggleUseTrainedInMatches: () => void;
  onResetBrain: () => void;
}

export const RlTrainingPanel: React.FC<RlTrainingPanelProps> = ({
  rlState,
  isAutoTraining,
  isBatchBusy,
  useTrainedInMatches,
  onTrainBatch,
  onToggleAutoTrain,
  onToggleUseTrainedInMatches,
  onResetBrain,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const summary = useMemo(() => summarizeRlProgress(rlState), [rlState]);
  const totalDecisive = rlState.championWins + rlState.challengerWins;
  const champRate =
    totalDecisive > 0
      ? Math.round((rlState.championWins / totalDecisive) * 100)
      : 0;

  return (
    <div
      data-testid="rl-training-panel"
      className="pointer-events-auto absolute left-3 bottom-3 flex items-end gap-1.5 z-20"
    >
      {!collapsed && (
        <div
          className="w-[308px] max-w-[82vw] max-h-[70dvh] overflow-y-auto rounded-2xl border border-slate-700/90 p-3 shadow-2xl text-slate-100"
          style={{ backgroundColor: 'rgba(11, 18, 32, 0.94)' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-slate-800/90">
            <div>
              <div className="font-display text-xs font-extrabold tracking-wide text-amber-300 uppercase">
                Actor-Critic RL Training
              </div>
              <div className="text-[10px] text-slate-400">
                10v10 League · Gen #{rlState.generation} · {rlState.totalMatches} matches
              </div>
            </div>
            <button
              type="button"
              data-testid="rl-collapse-btn"
              onClick={() => setCollapsed(true)}
              title="Hide Panel"
              className="px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-[10px] font-bold cursor-pointer"
            >
              ‹ Hide
            </button>
          </div>

          {/* Knowledge / Exploration Progress */}
          <div className="mb-2.5">
            <div className="flex items-center justify-between text-[10px] mb-1">
              <span className="text-slate-300 font-semibold">
                Learned Knowledge: <strong className="text-emerald-300">{summary.knowledgePct}%</strong>
              </span>
              <span className="text-slate-400 tabular-nums">
                Explore ε {summary.explorationPct}% · League {rlState.hallOfFame.length}/4
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${summary.knowledgePct}%` }}
              />
            </div>
          </div>

          {/* Core Metrics Grid */}
          <div className="grid grid-cols-3 gap-1.5 mb-2.5">
            <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2 py-1.5">
              <div className="text-[9px] text-slate-400 uppercase font-semibold">Champ / Chall</div>
              <div className="text-xs font-bold tabular-nums text-white mt-0.5">
                {rlState.championWins} · {rlState.challengerWins}
              </div>
              <div className="text-[9px] text-rose-300 tabular-nums">{champRate}% win rate</div>
            </div>
            <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2 py-1.5">
              <div className="text-[9px] text-slate-400 uppercase font-semibold">Avg Progress</div>
              <div className="text-xs font-bold tabular-nums text-sky-300 mt-0.5">
                {rlState.avgProgressMeters.toFixed(1)}m
              </div>
              <div className="text-[9px] text-slate-400 tabular-nums">
                {summary.avgProgressPct}% track
              </div>
            </div>
            <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2 py-1.5">
              <div className="text-[9px] text-slate-400 uppercase font-semibold">A2C Updates</div>
              <div className="text-xs font-bold tabular-nums text-amber-300 mt-0.5">
                {rlState.totalPolicyUpdates}
              </div>
              <div className="text-[9px] text-slate-400 tabular-nums">
                Avg R: {rlState.avgBaselineReturn.toFixed(2)}
              </div>
            </div>
          </div>

          {/* Learned Tactical Probabilities */}
          <div className="rounded-lg bg-slate-900/75 border border-slate-800/90 p-2 mb-2.5">
            <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wide mb-1.5">
              Learned Tactical Policies
            </div>
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-1 text-[10px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Gap Dash</span>
                <span className="font-bold text-emerald-300 tabular-nums">{summary.gapDashPct}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Ice Brake</span>
                <span className="font-bold text-sky-300 tabular-nums">{summary.iceControlPct}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Trap Wait</span>
                <span className="font-bold text-amber-300 tabular-nums">{summary.hazardWaitPct}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Frontline Trap</span>
                <span className="font-bold text-rose-300 tabular-nums">{summary.frontlineTrapPct}%</span>
              </div>
            </div>
          </div>

          {/* Top Contextual Cards */}
          <div className="mb-2.5">
            <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wide mb-1">
              Top Card Advantages
            </div>
            <div className="space-y-1">
              {summary.topCards.map((card, i) => (
                <div
                  key={card.kind}
                  className="flex items-center justify-between rounded-md bg-slate-900/70 px-2 py-1 text-[10px]"
                >
                  <span className="text-slate-200 truncate pr-2">
                    {i + 1}. {card.name}
                  </span>
                  <span className="font-bold tabular-nums text-amber-300 shrink-0">
                    {card.advantage >= 0 ? `+${card.advantage.toFixed(2)}` : card.advantage.toFixed(2)}
                    {card.winRatePct !== null ? ` · ${card.winRatePct}%` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Insights */}
          <div className="rounded-lg bg-slate-900/60 border border-slate-800/70 px-2 py-1.5 mb-2.5 space-y-0.5">
            {summary.insights.slice(0, 2).map((line, idx) => (
              <div key={idx} className="text-[10px] leading-snug text-slate-300">
                {line}
              </div>
            ))}
          </div>

          {/* Training Controls */}
          <div className="grid grid-cols-3 gap-1.5 mb-2">
            <button
              type="button"
              data-testid="rl-train-10-btn"
              disabled={isBatchBusy || isAutoTraining}
              onClick={() => onTrainBatch(10)}
              className="py-1.5 rounded-lg bg-sky-500/90 hover:bg-sky-400 disabled:opacity-45 text-slate-950 font-display text-[11px] font-extrabold cursor-pointer transition-colors"
            >
              +10 Matches
            </button>
            <button
              type="button"
              data-testid="rl-train-50-btn"
              disabled={isBatchBusy || isAutoTraining}
              onClick={() => onTrainBatch(50)}
              className="py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 font-display text-[11px] font-extrabold cursor-pointer transition-colors"
            >
              +50 Matches
            </button>
            <button
              type="button"
              data-testid="rl-auto-train-btn"
              disabled={isBatchBusy && !isAutoTraining}
              onClick={onToggleAutoTrain}
              className={`py-1.5 rounded-lg font-display text-[11px] font-extrabold cursor-pointer transition-colors ${
                isAutoTraining
                  ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                  : 'bg-slate-800 text-slate-100 hover:bg-slate-700 border border-slate-700'
              }`}
            >
              {isAutoTraining ? 'Stop' : 'Auto Train'}
            </button>
          </div>

          {/* Bottom Toggles */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/90">
            <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="rl-use-trained-checkbox"
                checked={useTrainedInMatches}
                onChange={onToggleUseTrainedInMatches}
                className="accent-amber-400 cursor-pointer"
              />
              <span>Use in Solo &amp; Watch</span>
            </label>
            <button
              type="button"
              data-testid="rl-reset-btn"
              onClick={onResetBrain}
              className="px-2 py-1 rounded-md bg-rose-950/70 hover:bg-rose-900/80 border border-rose-700/60 text-rose-200 text-[10px] font-bold cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {collapsed && (
        <button
          type="button"
          data-testid="rl-expand-btn"
          onClick={() => setCollapsed(false)}
          className="px-3 py-2 rounded-xl border border-slate-700/90 text-amber-300 font-display text-xs font-extrabold shadow-xl cursor-pointer hover:bg-slate-800/90"
          style={{ backgroundColor: 'rgba(11, 18, 32, 0.92)' }}
        >
          RL Training › #{rlState.generation} ({summary.knowledgePct}%)
        </button>
      )}
    </div>
  );
};
