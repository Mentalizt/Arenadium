import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BuildableCategory } from '../game/arenaPhysics';
import { getBlockThumbnails } from '../game/blockMeshes';
import { DraftActor, DraftCardState, SOLO_MATCH_SPEC } from '../game/soloMatch';
import { soundEngine } from '../game/soundEffects';

interface SoloDraftModalProps {
  roundNumber: number;
  cards: readonly DraftCardState[];
  currentTurn?: DraftActor;
  pickTimeLeftSec: number;
  playerPickCount?: number;
  aiPickCount?: number;
  // Multi overrides
  isDraftCompleteOverride?: boolean;
  isMyTurnOverride?: boolean;
  activeTurnLabelOverride?: string;
  progressLabelOverride?: string;
  onSelectCard: (index: number) => void;
}

const CATEGORY_LABELS: Record<BuildableCategory, string> = {
  platform: 'Platform',
  trap: 'Trap',
  special: 'Special',
};

export const SoloDraftModal: React.FC<SoloDraftModalProps> = ({
  roundNumber,
  cards,
  currentTurn = 'player',
  pickTimeLeftSec,
  playerPickCount = 0,
  aiPickCount = 0,
  isDraftCompleteOverride,
  isMyTurnOverride,
  activeTurnLabelOverride,
  progressLabelOverride,
  onSelectCard,
}) => {
  const thumbnails = useMemo(() => getBlockThumbnails(), []);
  const isDraftComplete =
    isDraftCompleteOverride ??
    (playerPickCount >= SOLO_MATCH_SPEC.picksPerPlayer &&
      aiPickCount >= SOLO_MATCH_SPEC.picksPerPlayer);
  const isPlayerTurn =
    isMyTurnOverride ?? (currentTurn === 'player' && !isDraftComplete);

  const prevTurnRef = useRef<boolean>(false);
  const [turnCueSeq, setTurnCueSeq] = useState(0);
  const [showTurnCue, setShowTurnCue] = useState(false);

  useEffect(() => {
    const wasPlayerTurn = prevTurnRef.current;
    prevTurnRef.current = isPlayerTurn;
    if (isPlayerTurn && !wasPlayerTurn) {
      soundEngine.playYourTurn();
      setTurnCueSeq((n) => n + 1);
      setShowTurnCue(true);
      const timer = window.setTimeout(() => {
        setShowTurnCue(false);
      }, 1300);
      return () => window.clearTimeout(timer);
    }
    if (!isPlayerTurn) {
      setShowTurnCue(false);
    }
  }, [isPlayerTurn]);

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-2 pointer-events-auto"
      style={{ backgroundColor: 'rgba(2, 6, 23, 0.8)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Block Draft Round"
        data-testid="solo-draft-modal"
        className={`relative w-[1080px] max-w-[96%] max-h-[90%] rounded-2xl border shadow-2xl flex flex-col overflow-hidden transition-colors duration-200 ${
          isPlayerTurn
            ? 'border-amber-400/90 ring-2 ring-amber-400/35'
            : 'border-slate-700/90'
        }`}
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.97)' }}
      >
        {showTurnCue && (
          <div
            key={`sweep-${turnCueSeq}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-amber-300 shadow-[inset_0_0_28px_rgba(251,191,36,0.28)] animate-your-turn-sweep z-20"
          />
        )}

        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              data-testid="draft-turn-label"
              className={`font-display text-sm font-bold tracking-wide whitespace-nowrap ${
                isDraftComplete
                  ? 'text-emerald-300'
                  : isPlayerTurn
                    ? 'text-amber-300'
                    : 'text-sky-300'
              }`}
            >
              {activeTurnLabelOverride ??
                (isDraftComplete
                  ? 'Draft Complete'
                  : isPlayerTurn
                    ? 'Your Turn'
                    : 'Opponent Picking')}
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-num text-xs text-slate-300 whitespace-nowrap">
              Round {roundNumber}
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-num text-xs text-slate-400 whitespace-nowrap truncate">
              {progressLabelOverride ??
                `You ${playerPickCount}/${SOLO_MATCH_SPEC.picksPerPlayer} · Opponent ${aiPickCount}/${SOLO_MATCH_SPEC.picksPerPlayer}`}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showTurnCue && (
              <div
                key={`banner-${turnCueSeq}`}
                data-testid="your-turn-cue"
                className="pointer-events-none px-2.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-display text-xs font-extrabold tracking-wide uppercase shadow-lg animate-your-turn-banner"
              >
                Your Turn — Pick a Card
              </div>
            )}

            <div
              data-testid="draft-timer"
              className={`font-mono-num text-xs font-bold px-2.5 py-1 rounded-md border shrink-0 ${
                pickTimeLeftSec <= 3
                  ? 'border-rose-500/70 text-rose-300 bg-rose-950/50'
                  : 'border-slate-700 text-slate-100 bg-slate-900'
              }`}
            >
              {pickTimeLeftSec}s
            </div>
          </div>
        </div>

        <div className="overflow-y-auto overflow-x-hidden p-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
            {cards.map((card, idx) => {
              const { entry, pickedBy, pickedTeam, pickedName } = card;
              const isPicked = pickedBy !== null || Boolean(card.pickedSlotId);
              const disabled = isPicked || !isPlayerTurn;
              const isLeftTeam = pickedBy === 'player' || pickedTeam === 'left';
              const borderClass = isPicked
                ? isLeftTeam
                  ? 'border-rose-500/80 bg-rose-950/25'
                  : 'border-sky-500/80 bg-sky-950/25'
                : isPlayerTurn
                  ? 'border-slate-700/90 hover:border-amber-400 bg-slate-900 cursor-pointer active:scale-[0.98]'
                  : 'border-slate-800 bg-slate-900/75 opacity-80 cursor-wait';

              return (
                <button
                  key={`${entry.kind}-${idx}`}
                  type="button"
                  disabled={disabled}
                  data-testid={`draft-card-${idx}`}
                  data-kind={entry.kind}
                  onClick={() => onSelectCard(idx)}
                  className={`relative rounded-xl border transition-all overflow-hidden flex flex-col text-left group ${borderClass}`}
                >
                  <div className="relative h-[76px] md:h-[92px] w-full bg-slate-950/75 flex items-center justify-center overflow-hidden border-b border-slate-800/80 shrink-0">
                    <img
                      src={thumbnails[entry.kind]}
                      alt={entry.name}
                      className={`w-full h-full object-contain pointer-events-none select-none ${
                        isPicked ? 'opacity-45' : ''
                      }`}
                    />
                    {isPicked && (
                      <span
                        className={`absolute inset-x-0 bottom-1 mx-auto w-fit px-1.5 py-0.5 rounded text-[10px] font-bold shadow ${
                          isLeftTeam
                            ? 'bg-rose-500 text-white'
                            : 'bg-sky-500 text-slate-950'
                        }`}
                      >
                        {pickedName ?? (pickedBy === 'player' ? 'Your Pick' : 'Opponent Pick')}
                      </span>
                    )}
                  </div>
                  <div className="p-2 flex flex-col gap-1 flex-1">
                    <div className="font-display text-xs font-bold text-white leading-tight truncate group-hover:text-amber-300">
                      {entry.name}
                    </div>
                    <div className="text-[10px] font-medium text-sky-400 leading-tight truncate">
                      {CATEGORY_LABELS[entry.category]}
                      {entry.rotatable ? ' · ↻' : ''}
                    </div>
                    <div className="text-[11px] text-slate-300 leading-snug line-clamp-3">
                      {entry.summary}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
