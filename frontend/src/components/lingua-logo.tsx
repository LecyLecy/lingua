import * as React from 'react';
import { cn } from '@/lib/utils';

interface LinguaLogoProps {
  className?: string;
}

export function LinguaLogo({ className }: LinguaLogoProps) {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `lingua-bg-${uid}`;
  const glowId = `lingua-glow-${uid}`;
  const waveId = `lingua-wave-${uid}`;
  const borderId = `lingua-border-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn(
        'h-8 w-8 shrink-0 drop-shadow-[0_4px_12px_rgba(45,212,191,0.18)] transition-transform duration-300 ease-out group-hover:scale-[1.06]',
        className,
      )}
    >
      <defs>
        <linearGradient id={bgId} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#131D26" />
          <stop offset="100%" stopColor="#090D12" />
        </linearGradient>
        <radialGradient
          id={glowId}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(22 10) rotate(130) scale(20)"
        >
          <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.34" />
          <stop offset="65%" stopColor="#38BDF8" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#090D12" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={waveId} x1="14" y1="8.5" x2="23" y2="19.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5EEAD4" />
          <stop offset="55%" stopColor="#2DD4BF" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
        <linearGradient id={borderId} x1="3" y1="2" x2="29" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5EEAD4" stopOpacity="0.45" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.28" />
        </linearGradient>
      </defs>

      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.25" fill={`url(#${bgId})`} />
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.25" fill={`url(#${glowId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="30.5"
        height="30.5"
        rx="8.25"
        stroke={`url(#${borderId})`}
        strokeWidth="1"
      />

      {/* Geometric L frame */}
      <path
        d="M8.5 8.2V20.4C8.5 22.1673 9.93269 23.6 11.7 23.6H18.6"
        stroke="#FAFAFA"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Three acoustic waveform bars with subtle hover wave pulse */}
      <line
        x1="14.2"
        y1="12.2"
        x2="14.2"
        y2="17"
        stroke={`url(#${waveId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
        className="origin-[14.2px_14.6px] transition-transform duration-300 ease-out group-hover:scale-y-[1.22]"
      />
      <line
        x1="18.2"
        y1="9"
        x2="18.2"
        y2="18.6"
        stroke={`url(#${waveId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
        className="origin-[18.2px_13.8px] transition-transform delay-75 duration-300 ease-out group-hover:scale-y-[0.82]"
      />
      <line
        x1="22.2"
        y1="12.2"
        x2="22.2"
        y2="17"
        stroke={`url(#${waveId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
        className="origin-[22.2px_14.6px] transition-transform delay-150 duration-300 ease-out group-hover:scale-y-[1.28]"
      />

      {/* Signal accent dot */}
      <circle
        cx="23.2"
        cy="23.6"
        r="1.8"
        fill="#2DD4BF"
        className="transition-opacity duration-300 group-hover:opacity-100"
      />
    </svg>
  );
}
