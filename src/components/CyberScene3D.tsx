import { AppThemeId } from '../lib/types';

export function AmbientLighting({
  theme = 'emerald_ops',
  isDark = true,
}: {
  theme?: AppThemeId;
  isDark?: boolean;
}) {
  const glowColors: Record<AppThemeId, [string, string, string]> = {
    emerald_ops: ['bg-emerald-500/18', 'bg-teal-500/14', 'bg-emerald-600/15'],
    crimson_fury: ['bg-rose-500/18', 'bg-orange-500/14', 'bg-red-600/15'],
    cyber_blue: ['bg-sky-500/18', 'bg-indigo-500/14', 'bg-blue-600/15'],
    royal_gold: ['bg-amber-500/18', 'bg-yellow-500/14', 'bg-amber-600/15'],
    violet_storm: ['bg-purple-500/18', 'bg-pink-500/14', 'bg-fuchsia-600/15'],
    sunset_blaze: ['bg-orange-500/18', 'bg-amber-500/14', 'bg-orange-600/15'],
    arctic_ice: ['bg-teal-500/18', 'bg-cyan-400/14', 'bg-teal-600/15'],
    neon_lime: ['bg-lime-500/18', 'bg-teal-400/14', 'bg-lime-600/15'],
    obsidian_rose: ['bg-pink-500/18', 'bg-rose-400/14', 'bg-pink-600/15'],
    cobalt_stealth: ['bg-indigo-500/18', 'bg-sky-400/14', 'bg-indigo-600/15'],
    pure_white: ['bg-blue-200/20', 'bg-sky-100/25', 'bg-slate-200/20'],
  };
  const [c1, c2, c3] = glowColors[theme] || glowColors.emerald_ops;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 pointer-events-none z-0 overflow-hidden transition-opacity duration-300 ${
        theme === 'pure_white' ? 'opacity-25' : isDark ? 'opacity-100' : 'opacity-45'
      }`}
    >
      <div className={`absolute -top-32 -left-24 w-[480px] h-[480px] rounded-full ${c1} blur-[140px]`} />
      <div className={`absolute top-1/3 -right-32 w-[420px] h-[420px] rounded-full ${c2} blur-[130px]`} />
      <div className={`absolute -bottom-32 left-1/3 w-[520px] h-[360px] rounded-full ${c3} blur-[150px]`} />
    </div>
  );
}

export function CyberCore3D({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`relative flex items-center justify-center pointer-events-none select-none ${className}`}
      style={{ perspective: '900px' }}
    >
      <div
        className="relative w-44 h-44 flex items-center justify-center float-3d"
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* Ambient core glow */}
        <div className="absolute w-24 h-24 rounded-full bg-emerald-400/25 blur-2xl" />

        {/* Outer orbital 3D ring */}
        <div
          className="absolute inset-0 rounded-full border border-emerald-400/45 shadow-[0_0_25px_rgba(16,185,129,0.3)] ring-3d-a"
          style={{ transformStyle: 'preserve-3d' }}
        />

        {/* Inner tilted 3D ring */}
        <div
          className="absolute inset-4 rounded-full border border-cyan-300/40 shadow-[0_0_20px_rgba(45,212,191,0.25)] ring-3d-b"
          style={{ transformStyle: 'preserve-3d' }}
        />

        {/* Central illuminated prism */}
        <div
          className="w-16 h-16 rounded-xl bg-gradient-to-br from-emerald-400/30 to-emerald-900/40 border border-emerald-300/50 backdrop-blur-md shadow-[0_0_32px_rgba(16,185,129,0.45)] flex items-center justify-center"
          style={{ transform: 'rotateZ(45deg) translateZ(20px)' }}
        >
          <div className="w-6 h-6 rounded-sm bg-emerald-400/70 shadow-[0_0_16px_rgba(52,211,153,0.9)]" />
        </div>
      </div>
    </div>
  );
}
