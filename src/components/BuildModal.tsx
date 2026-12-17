import React, { useMemo, useState } from 'react';
import {
  BUILDABLE_CATALOG,
  BuildableBlockKind,
  BuildableCategory,
} from '../game/arenaPhysics';
import { getBlockThumbnails } from '../game/blockMeshes';

interface BuildModalProps {
  onSelectBlock: (kind: BuildableBlockKind) => void;
  onResetPosition: () => void;
  onClearArena: () => void;
  onClose: () => void;
}

type CategoryFilter = 'all' | BuildableCategory;

const CATEGORY_TABS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'platform', label: 'Platform' },
  { id: 'trap', label: 'Trap' },
  { id: 'special', label: 'Special' },
];

const CATEGORY_LABELS: Record<BuildableCategory, string> = {
  platform: 'Platform',
  trap: 'Trap',
  special: 'Special',
};

export const BuildModal: React.FC<BuildModalProps> = ({
  onSelectBlock,
  onResetPosition,
  onClearArena,
  onClose,
}) => {
  const thumbnails = useMemo(() => getBlockThumbnails(), []);
  const [category, setCategory] = useState<CategoryFilter>('all');

  const items = useMemo(
    () =>
      category === 'all'
        ? BUILDABLE_CATALOG
        : BUILDABLE_CATALOG.filter((item) => item.category === category),
    [category],
  );

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-2 pointer-events-auto"
      style={{ backgroundColor: 'rgba(2, 6, 23, 0.78)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Block Build Menu"
        data-testid="build-modal"
        className="w-[576px] max-w-[96%] max-h-[84%] rounded-2xl border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.97)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-xs font-bold text-white tracking-wide">
              Select Block
            </h2>
            <span className="font-mono-num text-[10.5px] text-slate-400">
              {items.length}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Block Categories"
            className="flex items-center gap-1 rounded-lg bg-slate-900/90 p-0.5 border border-slate-800"
          >
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`build-filter-${tab.id}`}
                  onClick={() => setCategory(tab.id)}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="reset-pos-btn"
              aria-label="Reset Position"
              title="Reset Position"
              onClick={() => {
                onResetPosition();
                onClose();
              }}
              className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-sky-300 hover:text-sky-200 flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-3.5 h-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>

            <button
              type="button"
              data-testid="clear-arena-btn"
              aria-label="Clear Arena"
              title="Clear Arena"
              onClick={() => {
                onClearArena();
                onClose();
              }}
              className="w-6 h-6 rounded-md bg-slate-800 hover:bg-rose-950/80 text-rose-300 hover:text-rose-200 flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-3.5 h-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6" />
                <path d="M14 11v6" />
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>

            <button
              type="button"
              aria-label="Close Build Menu"
              onClick={onClose}
              className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="overflow-y-auto overflow-x-hidden p-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {items.map((entry) => (
              <button
                key={entry.kind}
                type="button"
                data-testid={`build-card-${entry.kind}`}
                onClick={() => onSelectBlock(entry.kind)}
                className="rounded-xl border border-slate-700/90 hover:border-sky-400 active:scale-[0.98] transition-colors overflow-hidden cursor-pointer bg-slate-900 flex flex-col text-left group"
              >
                <div className="relative h-[64px] w-full bg-slate-950/75 flex items-center justify-center overflow-hidden border-b border-slate-800/80">
                  <img
                    src={thumbnails[entry.kind]}
                    alt={entry.name}
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />
                </div>
                <div className="p-1.5 flex flex-col gap-0.5">
                  <div className="font-display text-[11px] font-bold text-white leading-tight truncate group-hover:text-sky-300">
                    {entry.name}
                  </div>
                  <div className="text-[9.5px] font-medium text-sky-400 leading-tight truncate">
                    {CATEGORY_LABELS[entry.category]}
                    {entry.rotatable ? ' · ↻' : ''}
                  </div>
                  <div className="text-[10px] text-slate-300 leading-snug line-clamp-2">
                    {entry.summary}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
