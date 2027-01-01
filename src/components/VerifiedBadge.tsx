import { Crown } from 'lucide-react';
import { getShopFrame, VerifiedApplicantType } from '../lib/types';

export function VerifiedBadge({
  isVerified,
  verifiedType,
  size = 'sm',
}: {
  isVerified?: boolean;
  verifiedType?: VerifiedApplicantType;
  size?: 'xs' | 'sm' | 'md';
}) {
  if (!isVerified) return null;
  const isCreator = verifiedType === 'creator';
  const dim =
    size === 'xs'
      ? 'w-3.5 h-3.5'
      : size === 'md'
        ? 'w-5 h-5'
        : 'w-4 h-4';
  const color = isCreator ? '#FBBF24' : '#38BDF8';
  const checkColor = isCreator ? '#0F172A' : '#FFFFFF';
  const label = isCreator ? 'Verified Creator' : 'Verified Player';

  return (
    <span
      className="inline-flex items-center shrink-0 align-middle"
      title={label}
      aria-label={label}
    >
      <svg viewBox="0 0 24 24" className={`${dim} drop-shadow-sm`} fill="none">
        <path
          d="M12 1.8l2.5 2.1 3.3-.3.9 3.2 2.9 1.6-1 3.1 1 3.1-2.9 1.6-.9 3.2-3.3-.3L12 22.2l-2.5-2.1-3.3.3-.9-3.2-2.9-1.6 1-3.1-1-3.1 2.9-1.6.9-3.2 3.3.3L12 1.8z"
          fill={color}
        />
        <path
          d="M8.4 12.2l2.3 2.4 4.9-5.1"
          stroke={checkColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function CoinIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#F59E0B" stroke="#FEF08A" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="6.8" fill="#D97706" opacity="0.55" />
      <path
        d="M12 7.3v9.4M9.5 10.2c0-1.1 1.1-1.7 2.5-1.7s2.5.6 2.5 1.7-1 1.5-2.5 1.8c-1.5.3-2.5.8-2.5 1.9s1.1 1.7 2.5 1.7 2.5-.6 2.5-1.7"
        stroke="#FEF9C3"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AvatarFrameWrap({
  frameId,
  size = 'lg',
  children,
}: {
  frameId?: string;
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}) {
  const frame = getShopFrame(frameId);
  const padClass = size === 'sm' ? 'p-[2px]' : size === 'md' ? 'p-[3px]' : 'p-[4px]';
  const innerSizeClass = size === 'sm' ? 'w-10 h-10' : size === 'md' ? 'w-12 h-12' : 'w-24 h-24';
  const showGlow = size !== 'sm';
  const showOrbitSpark = size === 'lg';
  const crownSize = size === 'sm' ? 'w-3.5 h-3.5 -top-2' : size === 'md' ? 'w-5 h-5 -top-3.5' : 'w-7 h-7 -top-4';
  const sparkTintMap: Record<string, string> = {
    rgb: '#22d3ee',
    gold: '#fde047',
    cyber: '#38bdf8',
    inferno: '#fb923c',
    royal: '#e879f9',
    diamond: '#bae6fd',
    crown: '#facc15',
  };
  const sparkTint = sparkTintMap[frame.id] || '#22d3ee';

  return (
    <div className="relative inline-flex shrink-0">
      {showGlow && <div className={frame.glowClass} aria-hidden="true" />}
      {showOrbitSpark && (
        <div
          className="frame-orbit-spark"
          style={{ '--spark-tint': sparkTint } as React.CSSProperties}
          aria-hidden="true"
        />
      )}
      {frame.hasCrown && (
        <Crown
          aria-hidden="true"
          className={`${crownSize} absolute left-1/2 -translate-x-1/2 z-20 text-amber-300 fill-amber-400 drop-shadow-[0_2px_8px_rgba(251,191,36,0.9)]`}
        />
      )}
      <div className={`${frame.ringClass} ${padClass}`}>
        <div className={`relative z-10 ${innerSizeClass} rounded-full overflow-hidden bg-[#0a1210] flex items-center justify-center`}>
          {children}
        </div>
      </div>
    </div>
  );
}
