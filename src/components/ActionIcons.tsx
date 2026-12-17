import React from 'react';

interface IconGraphicProps {
  className?: string;
}

export const SprintIconGraphic: React.FC<IconGraphicProps> = ({
  className = 'w-[42px] h-[42px]',
}) => (
  // Running foot on right with 2 horizontal speed lines on left ("Ayak solunda 2 çizgi")
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M1.5 10h4.5" />
    <path d="M2 14.5h4" />
    <path d="M10.5 5.5v6.5l-1.5 2.5v3h12.5v-2.4c0-1.2-.9-2-2.2-2.3l-2.8-.7-1.7-6.6z" />
    <path d="M10.5 8.5h4.2" />
  </svg>
);

export const DashIconGraphic: React.FC<IconGraphicProps> = ({
  className = 'w-[42px] h-[42px]',
}) => (
  // Bold forward-lunging character body on right with 3 speed lines on left ("Beden solunda 3 çizgi")
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="2.0"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {/* 3 speed lines on the left */}
    <path d="M1.5 8.5h5.5" />
    <path d="M1 12h6.5" />
    <path d="M2 15.5h5" />

    {/* Head */}
    <circle cx="17.2" cy="5.2" r="2.1" fill="currentColor" fillOpacity="0.25" />

    {/* Leaning athletic torso ("beden") */}
    <path
      d="M13.3 9.2l4.5.6-1.7 5.4-4-.9z"
      fill="currentColor"
      fillOpacity="0.28"
    />

    {/* Trailing arm & reaching front arm */}
    <path d="M13.3 9.8l-2.8 1.6" />
    <path d="M17.5 10.2l3.4 1.1" />

    {/* Trailing leg & lunging front knee */}
    <path d="M12.6 14.5l-2.6 4.8" />
    <path d="M15.8 15.1l3.3 1.5-1.3 3.4" />
  </svg>
);
