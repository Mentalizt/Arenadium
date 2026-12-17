import React, { useEffect, useRef } from 'react';

interface VirtualJoystickProps {
  onVectorChange: (x: number, z: number) => void;
  keyboardVector: { x: number; z: number };
}

export const VirtualJoystick: React.FC<VirtualJoystickProps> = ({
  onVectorChange,
  keyboardVector,
}) => {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);

  // Inner knob 32x32px, max drag radius 24px
  const maxRadius = 24;

  const applyKnobDom = (ox: number, oy: number, active: boolean) => {
    const knob = knobRef.current;
    if (!knob) return;
    knob.style.transform = `translate3d(${ox}px, ${oy}px, 0)`;
    knob.style.backgroundColor = active || Math.hypot(ox, oy) > 2 ? '#0ea5e9' : '#334155';
  };

  useEffect(() => {
    if (activePointerIdRef.current !== null) return;
    applyKnobDom(keyboardVector.x * maxRadius, keyboardVector.z * maxRadius, false);
  }, [keyboardVector.x, keyboardVector.z]);

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = clientX - cx;
    const dy = clientY - cy;

    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, maxRadius);
    const angle = Math.atan2(dy, dx);

    const ox = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
    const oy = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;

    applyKnobDom(ox, oy, true);
    onVectorChange(ox / maxRadius, oy / maxRadius);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
    activePointerIdRef.current = e.pointerId;
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    activePointerIdRef.current = null;
    applyKnobDom(keyboardVector.x * maxRadius, keyboardVector.z * maxRadius, false);
    onVectorChange(0, 0);
  };

  return (
    <div className="pointer-events-auto flex items-center justify-center">
      <div
        ref={baseRef}
        data-testid="joystick"
        role="application"
        aria-label="Movement Joystick"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative w-[96px] h-[96px] rounded-full border-2 border-slate-500/50 cursor-grab active:cursor-grabbing flex items-center justify-center touch-none"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
      >
        <div className="absolute inset-2 rounded-full border border-slate-400/20 pointer-events-none" />
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 w-full h-full pointer-events-none opacity-40"
          aria-hidden="true"
        >
          <path d="M50 10 L54 18 L46 18 Z" fill="#94a3b8" />
          <path d="M50 90 L54 82 L46 82 Z" fill="#94a3b8" />
          <path d="M10 50 L18 54 L18 46 Z" fill="#94a3b8" />
          <path d="M90 50 L82 54 L82 46 Z" fill="#94a3b8" />
        </svg>

        <div
          ref={knobRef}
          data-testid="joystick-knob"
          className="w-[32px] h-[32px] rounded-full border-2 border-sky-300/80 pointer-events-none flex items-center justify-center"
          style={{
            backgroundColor: '#334155',
            transform: 'translate3d(0px, 0px, 0)',
          }}
        >
          <div className="w-2.5 h-2.5 rounded-full bg-white/80" />
        </div>
      </div>
    </div>
  );
};
