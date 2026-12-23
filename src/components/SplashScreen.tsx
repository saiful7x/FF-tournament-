import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppConfig,
  DEFAULT_APP_CONFIG,
  DEFAULT_APP_LOGO_URL,
  sanitizeDisplayImageUrl,
} from '../lib/types';

interface SplashScreenProps {
  config: AppConfig;
  ready: boolean;
  isDark: boolean;
  onComplete: () => void;
  previewMode?: boolean;
}

const DEFAULT_STATUS_LINES = [
  'সার্ভারের সাথে সংযোগ স্থাপন করা হচ্ছে...',
  'লাইভ টুর্নামেন্ট ও রুম ডাটা লোড হচ্ছে...',
  'আপনার প্রোফাইল ও ওয়ালেট প্রস্তুত করা হচ্ছে...',
  'সবকিছু প্রস্তুত! অ্যারেনায় প্রবেশ করছেন...',
];

export function SplashScreen({
  config,
  ready,
  isDark,
  onComplete,
  previewMode = false,
}: SplashScreenProps) {
  const [progress, setProgress] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);
  const completedRef = useRef(false);

  const logoSrc = useMemo(() => {
    if (logoFailed) return DEFAULT_APP_LOGO_URL;
    return sanitizeDisplayImageUrl(config.appLogoUrl, DEFAULT_APP_LOGO_URL);
  }, [config.appLogoUrl, logoFailed]);

  useEffect(() => {
    setLogoFailed(false);
  }, [config.appLogoUrl]);

  const title = (config.splashTitle || DEFAULT_APP_CONFIG.splashTitle || 'FF TOUR').trim();
  const subtitle = (
    config.splashSubtitle ||
    DEFAULT_APP_CONFIG.splashSubtitle ||
    'Competitive Free Fire Tournament Arena'
  ).trim();
  const footerText = (
    config.splashFooterText ||
    DEFAULT_APP_CONFIG.splashFooterText ||
    'নিরাপদ • দ্রুত • বিশ্বস্ত টুর্নামেন্ট সিস্টেম'
  ).trim();

  const statusLines = useMemo(() => {
    const raw = (config.splashLoadingText || DEFAULT_APP_CONFIG.splashLoadingText || '').trim();
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.length > 0 ? lines : DEFAULT_STATUS_LINES;
  }, [config.splashLoadingText]);

  const activeLineIndex = Math.min(
    statusLines.length - 1,
    Math.floor((progress / 100) * statusLines.length)
  );
  const activeStatusLine = progress >= 100 ? statusLines[statusLines.length - 1] : statusLines[activeLineIndex];

  useEffect(() => {
    completedRef.current = false;
    setProgress(0);

    const startTime = performance.now();
    const targetDurationMs = previewMode ? 2400 : 1850;
    let rafId = 0;
    let finishTimer = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const ratio = Math.min(1, elapsed / targetDurationMs);
      // Smooth ease-out curve
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      const maxAllowed = ready || previewMode ? 100 : 92;
      const nextValue = Math.min(maxAllowed, Math.round(eased * 100));

      setProgress((prev) => (nextValue > prev ? nextValue : prev));

      if (nextValue >= 100) {
        if (!completedRef.current) {
          completedRef.current = true;
          finishTimer = window.setTimeout(() => {
            onComplete();
          }, 260);
        }
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (finishTimer) window.clearTimeout(finishTimer);
    };
  }, [ready, previewMode, onComplete]);

  // Ensure once `ready` flips true late, progress climbs cleanly from 92 -> 100
  useEffect(() => {
    if (!ready && !previewMode) return;
    if (progress < 92 || progress >= 100 || completedRef.current) return;
    const id = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          window.clearInterval(id);
          return 100;
        }
        const next = Math.min(100, prev + 2);
        if (next >= 100 && !completedRef.current) {
          completedRef.current = true;
          window.clearInterval(id);
          window.setTimeout(() => onComplete(), 260);
        }
        return next;
      });
    }, 28);
    return () => window.clearInterval(id);
  }, [ready, previewMode, progress, onComplete]);

  const ringRadius = 30;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress / 100);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between px-6 py-10 overflow-hidden select-none transition-colors duration-300 ${
        isDark ? 'bg-[#040807] text-white' : 'bg-[#f8fafc] text-slate-900'
      }`}
      style={{
        backgroundColor: 'var(--theme-bg)',
        color: 'var(--theme-text)',
      }}
    >
      {/* Subtle Ambient Aura */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] h-[360px] rounded-full blur-[120px] opacity-30"
          style={{ backgroundColor: 'var(--theme-accent, #10b981)' }}
        />
        <div
          className="absolute bottom-0 right-0 w-[260px] h-[260px] rounded-full blur-[110px] opacity-20"
          style={{ backgroundColor: 'var(--theme-accent-2, #22d3ee)' }}
        />
      </div>

      {/* Top Spacer / Optional Preview Close */}
      <div className="relative z-10 w-full flex justify-center min-h-[28px]">
        {previewMode && (
          <button
            type="button"
            onClick={onComplete}
            className="px-3.5 py-1.5 rounded-full text-[11px] font-bold border border-emerald-500/40 glass-subpanel cursor-pointer"
          >
            প্রিভিউ বন্ধ করুন (Close Preview)
          </button>
        )}
      </div>

      {/* Center Brand Logo + Title */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-sm w-full space-y-5">
        <div className="relative w-32 h-32 flex items-center justify-center">
          {/* Outer rotating orbital ring */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-transparent splash-orbit"
            style={{
              borderTopColor: 'var(--theme-accent, #10b981)',
              borderRightColor: 'var(--theme-accent-2, #22d3ee)',
            }}
          />
          {/* Soft glowing halo */}
          <div
            aria-hidden="true"
            className="absolute inset-2 rounded-full opacity-25 blur-md"
            style={{ backgroundColor: 'var(--theme-accent, #10b981)' }}
          />
          {/* Logo card */}
          <div
            className={`relative w-24 h-24 rounded-3xl overflow-hidden border-2 shadow-2xl flex items-center justify-center ${
              isDark ? 'bg-[#08120f] border-emerald-400/50' : 'bg-white border-slate-200'
            }`}
          >
            <img
              src={logoSrc}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        <div className="space-y-2">
          <h1
            className={`text-2xl sm:text-3xl font-extrabold tracking-tight ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            {title}
          </h1>
          <p
            className={`text-xs sm:text-sm leading-relaxed max-w-xs mx-auto ${
              isDark ? 'text-emerald-100/75' : 'text-slate-600'
            }`}
          >
            {subtitle}
          </p>
        </div>
      </div>

      {/* Bottom Loading Block: Circular Ring + 0-100% Bar + Status Messages */}
      <div className="relative z-10 w-full max-w-xs flex flex-col items-center gap-4">
        {/* Circular Percentage Progress Loader */}
        <div className="relative w-20 h-20 flex items-center justify-center">
          <svg className="w-20 h-20 -rotate-90" viewBox="0 0 72 72" aria-hidden="true">
            <circle
              cx="36"
              cy="36"
              r={ringRadius}
              fill="none"
              strokeWidth="5"
              className={isDark ? 'stroke-white/10' : 'stroke-slate-200'}
            />
            <circle
              cx="36"
              cy="36"
              r={ringRadius}
              fill="none"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringOffset}
              style={{
                stroke: 'var(--theme-accent, #10b981)',
                transition: 'stroke-dashoffset 80ms linear',
              }}
            />
          </svg>
          <span
            className={`absolute text-sm font-extrabold tabular-nums ${
              isDark ? 'text-emerald-300' : 'text-slate-900'
            }`}
          >
            {progress}%
          </span>
        </div>

        {/* Horizontal Progress Bar */}
        <div className="w-full space-y-2">
          <div
            className={`relative h-2.5 w-full rounded-full overflow-hidden border ${
              isDark ? 'bg-white/10 border-white/10' : 'bg-slate-200 border-slate-300/60'
            }`}
          >
            <div
              className="relative h-full rounded-full overflow-hidden transition-[width] duration-75"
              style={{
                width: `${progress}%`,
                background:
                  'linear-gradient(90deg, var(--theme-accent, #10b981), var(--theme-accent-2, #22d3ee))',
              }}
            >
              <div className="absolute inset-0 bg-white/30 w-1/2 splash-shimmer" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 text-[11px]">
            <span
              className={`truncate font-medium ${
                isDark ? 'text-emerald-100/80' : 'text-slate-700'
              }`}
            >
              {activeStatusLine}
            </span>
            <span
              className="font-extrabold tabular-nums shrink-0"
              style={{ color: 'var(--theme-accent, #10b981)' }}
            >
              {progress}/100%
            </span>
          </div>
        </div>

        {/* Footer Tagline */}
        {footerText && (
          <div
            className={`pt-2 text-[10px] tracking-wide text-center ${
              isDark ? 'text-emerald-200/50' : 'text-slate-400'
            }`}
          >
            {footerText}
          </div>
        )}
      </div>
    </div>
  );
}
