export function AmbientLighting() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
    >
      <div className="absolute -top-32 -left-24 w-[480px] h-[480px] rounded-full bg-emerald-500/18 blur-[140px]" />
      <div className="absolute top-1/3 -right-32 w-[420px] h-[420px] rounded-full bg-teal-500/14 blur-[130px]" />
      <div className="absolute -bottom-32 left-1/3 w-[520px] h-[360px] rounded-full bg-emerald-600/15 blur-[150px]" />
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
          className="absolute inset-4 rounded-full border border-teal-300/40 shadow-[0_0_20px_rgba(45,212,191,0.25)] ring-3d-b"
          style={{ transformStyle: 'preserve-3d' }}
        />

        {/* Central illuminated prism */}
        <div
          className="w-16 h-16 rounded-xl bg-gradient-to-br from-emerald-400/30 to-teal-900/40 border border-emerald-300/50 backdrop-blur-md shadow-[0_0_32px_rgba(16,185,129,0.45)] flex items-center justify-center"
          style={{ transform: 'rotateZ(45deg) translateZ(20px)' }}
        >
          <div className="w-6 h-6 rounded-sm bg-emerald-400/70 shadow-[0_0_16px_rgba(52,211,153,0.9)]" />
        </div>
      </div>
    </div>
  );
}
