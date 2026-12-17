import React, { useRef } from 'react';
import { DashIconGraphic, SprintIconGraphic } from './ActionIcons';

export interface DashAimState {
  active: boolean;
  x: number;
  z: number;
}

interface ActionControlsProps {
  onDash: (direction: { x: number; z: number } | null) => void;
  onDashAimChange: (aim: DashAimState) => void;
  onSprintHoldChange: (held: boolean) => void;
  sprintActive: boolean;
  dashCooldownRatio: number;
  buildModeActive?: boolean;
  canPlaceBlock?: boolean;
  onBuildConfirm?: () => void;
  onBuildCancel?: () => void;
  onBuildRotate?: () => void;
}

export const ActionControls: React.FC<ActionControlsProps> = ({
  onDash,
  onDashAimChange,
  onSprintHoldChange,
  sprintActive,
  dashCooldownRatio,
  buildModeActive = false,
  canPlaceBlock = true,
  onBuildConfirm,
  onBuildCancel,
  onBuildRotate,
}) => {
  const dashReady = dashCooldownRatio <= 0.01;
  const dashBtnRef = useRef<HTMLButtonElement>(null);
  const aimOverlayRef = useRef<HTMLDivElement>(null);
  const aimRayRef = useRef<HTMLDivElement>(null);
  const aimDotRef = useRef<HTMLDivElement>(null);
  const aimPointerIdRef = useRef<number | null>(null);
  const sprintPointerIdRef = useRef<number | null>(null);
  const isDraggingAimRef = useRef(false);

  const maxAimRadius = 34.5;
  const dragThreshold = 6;

  const setAimVisuals = (showRing: boolean, ox: number, oy: number, angleDeg: number) => {
    const overlay = aimOverlayRef.current;
    if (overlay) {
      overlay.style.display = showRing ? 'block' : 'none';
    }
    const showDir = showRing && Math.hypot(ox, oy) > 0;
    const ray = aimRayRef.current;
    if (ray) {
      ray.style.display = showDir ? 'block' : 'none';
      if (showDir) {
        ray.style.transform = `translate3d(0, -50%, 0) rotate(${angleDeg}deg)`;
      }
    }
    const dot = aimDotRef.current;
    if (dot) {
      dot.style.display = showDir ? 'block' : 'none';
      if (showDir) {
        dot.style.transform = `translate3d(${ox * 0.6}px, ${oy * 0.6}px, 0)`;
      }
    }
  };

  const updateAimFromPointer = (clientX: number, clientY: number) => {
    const el = dashBtnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > dragThreshold) {
      isDraggingAimRef.current = true;
      const clamped = Math.min(dist, maxAimRadius);
      const nx = dx / dist;
      const ny = dy / dist;
      const ox = nx * clamped;
      const oy = ny * clamped;
      const angleDeg = (Math.atan2(oy, ox) * 180) / Math.PI;
      setAimVisuals(true, ox, oy, angleDeg);
      onDashAimChange({ active: true, x: nx, z: ny });
    } else {
      isDraggingAimRef.current = false;
      setAimVisuals(true, 0, 0, 0);
      onDashAimChange({ active: false, x: 0, z: 0 });
    }
  };

  const handleDashPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dashReady) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
    aimPointerIdRef.current = e.pointerId;
    isDraggingAimRef.current = false;
    setAimVisuals(true, 0, 0, 0);
    updateAimFromPointer(e.clientX, e.clientY);
  };

  const handleDashPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (aimPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateAimFromPointer(e.clientX, e.clientY);
  };

  const handleDashPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (aimPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.currentTarget.blur();

    const el = dashBtnRef.current;
    let chosenDir: { x: number; z: number } | null = null;
    if (el && isDraggingAimRef.current) {
      const rect = el.getBoundingClientRect();
      const dx = e.clientX - (rect.left + rect.width / 2);
      const dy = e.clientY - (rect.top + rect.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist > dragThreshold) {
        chosenDir = { x: dx / dist, z: dy / dist };
      }
    }

    aimPointerIdRef.current = null;
    isDraggingAimRef.current = false;
    setAimVisuals(false, 0, 0, 0);
    onDashAimChange({ active: false, x: 0, z: 0 });
    onDash(chosenDir);
  };

  const handleDashPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (aimPointerIdRef.current !== e.pointerId) return;
    aimPointerIdRef.current = null;
    isDraggingAimRef.current = false;
    setAimVisuals(false, 0, 0, 0);
    onDashAimChange({ active: false, x: 0, z: 0 });
  };

  const handleDashKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (dashReady) onDash(null);
    }
  };

  const handleSprintPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
    sprintPointerIdRef.current = e.pointerId;
    onSprintHoldChange(true);
  };

  const handleSprintPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (sprintPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.currentTarget.blur();
    sprintPointerIdRef.current = null;
    onSprintHoldChange(false);
  };

  // Build Placement Mode: Rotate (90° CW), Cancel, Build — same 64x64 circle + 8px gap rules
  if (buildModeActive) {
    return (
      <div className="pointer-events-auto flex items-center gap-[8px]">
        {/* Rotate 90° Clockwise */}
        <button
          type="button"
          data-testid="rotate-btn"
          aria-label="Rotate Clockwise"
          onClick={(e) => {
            e.currentTarget.blur();
            onBuildRotate?.();
          }}
          className="relative w-[64px] h-[64px] rounded-full border-2 border-amber-400/80 text-amber-100 active:scale-95 flex flex-col items-center justify-center cursor-pointer"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-[42px] h-[42px] pointer-events-none"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 1 1-3-6.7" />
            <path d="M21 3v6h-6" />
          </svg>
        </button>

        {/* Cancel Build */}
        <button
          type="button"
          data-testid="cancel-btn"
          aria-label="Cancel Build"
          onClick={(e) => {
            e.currentTarget.blur();
            onBuildCancel?.();
          }}
          className="relative w-[64px] h-[64px] rounded-full border-2 border-red-400/80 text-red-100 active:scale-95 flex items-center justify-center cursor-pointer"
          style={{ backgroundColor: 'rgba(127, 29, 29, 0.88)' }}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-[42px] h-[42px] pointer-events-none"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6L6 18" />
            <path d="M6 6l12 12" />
          </svg>
        </button>

        {/* Confirm Build */}
        <button
          type="button"
          data-testid="build-confirm-btn"
          aria-label="Place Block"
          disabled={!canPlaceBlock}
          onClick={(e) => {
            e.currentTarget.blur();
            onBuildConfirm?.();
          }}
          className={`relative w-[64px] h-[64px] rounded-full border-2 flex items-center justify-center ${
            canPlaceBlock
              ? 'border-emerald-400 text-white active:scale-95 cursor-pointer'
              : 'border-slate-600 text-slate-400 cursor-not-allowed'
          }`}
          style={{
            backgroundColor: canPlaceBlock
              ? 'rgba(5, 150, 105, 0.9)'
              : 'rgba(15, 23, 42, 0.86)',
          }}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-[42px] h-[42px] pointer-events-none"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 6L9 17l-5-5" />
          </svg>
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-auto flex items-center gap-[8px]">
      {/* +50% Hold-to-Sprint Circular Button (64px x 64px) */}
      <button
        type="button"
        data-testid="sprint-btn"
        aria-label="Hold to Sprint"
        onPointerDown={handleSprintPointerDown}
        onPointerUp={handleSprintPointerEnd}
        onPointerCancel={handleSprintPointerEnd}
        onLostPointerCapture={handleSprintPointerEnd}
        className={`relative w-[64px] h-[64px] rounded-full border-2 flex flex-col items-center justify-center touch-none focus-visible:outline-2 focus-visible:outline-amber-400 cursor-pointer ${
          sprintActive
            ? 'scale-95 border-amber-400 text-amber-200'
            : 'border-slate-500/60 text-slate-200 hover:border-slate-300'
        }`}
        style={{
          backgroundColor: sprintActive
            ? 'rgba(180, 83, 9, 0.9)'
            : 'rgba(15, 23, 42, 0.84)',
        }}
      >
        <SprintIconGraphic className="w-[42px] h-[42px] pointer-events-none" />
      </button>

      {/* 5-Unit Drag-to-Aim Dash Circular Button (64px x 64px) */}
      <div className="relative flex items-center justify-center">
        <div
          ref={aimOverlayRef}
          className="absolute w-[96px] h-[96px] rounded-full border border-sky-400/50 pointer-events-none"
          style={{ display: 'none', backgroundColor: 'rgba(14, 165, 233, 0.08)' }}
        >
          <div
            ref={aimRayRef}
            className="absolute left-1/2 top-1/2 w-10 h-0.5 origin-left bg-sky-300 rounded-full"
            style={{ display: 'none' }}
          />
        </div>

        <button
          ref={dashBtnRef}
          type="button"
          data-testid="dash-btn"
          aria-label="Dash (Drag to Aim)"
          disabled={!dashReady}
          onPointerDown={handleDashPointerDown}
          onPointerMove={handleDashPointerMove}
          onPointerUp={handleDashPointerUp}
          onPointerCancel={handleDashPointerCancel}
          onKeyDown={handleDashKeyDown}
          className={`relative w-[64px] h-[64px] rounded-full border-2 flex items-center justify-center overflow-hidden touch-none focus-visible:outline-2 focus-visible:outline-sky-400 ${
            dashReady
              ? 'border-sky-400 text-white cursor-grab active:cursor-grabbing'
              : 'border-slate-600 text-slate-400 cursor-not-allowed'
          }`}
          style={{
            backgroundColor: dashReady
              ? 'rgba(2, 132, 199, 0.88)'
              : 'rgba(15, 23, 42, 0.86)',
          }}
        >
          {!dashReady && (
            <div
              className="absolute inset-x-0 bottom-0 bg-sky-500/25 pointer-events-none"
              style={{ height: `${Math.round((1 - dashCooldownRatio) * 100)}%` }}
            />
          )}

          <div
            ref={aimDotRef}
            className="absolute w-3 h-3 rounded-full bg-white pointer-events-none z-20"
            style={{ display: 'none' }}
          />

          <DashIconGraphic className="w-[42px] h-[42px] relative z-10 pointer-events-none" />
        </button>
      </div>
    </div>
  );
};
