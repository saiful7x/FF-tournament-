import { useEffect, useRef } from 'react';
import { AppThemeId } from '../lib/types';

const RAIN_PALETTES: Record<
  AppThemeId,
  { fade: string; bright: string; primary: string; lightFade: string; lightPrimary: string }
> = {
  emerald_ops: { fade: 'rgba(4, 8, 7, 0.16)', bright: '#6EE7B7', primary: '#10B981', lightFade: 'rgba(244, 248, 246, 0.2)', lightPrimary: '#059669' },
  crimson_fury: { fade: 'rgba(11, 4, 6, 0.16)', bright: '#FDA4AF', primary: '#F43F5E', lightFade: 'rgba(255, 245, 246, 0.2)', lightPrimary: '#E11D48' },
  cyber_blue: { fade: 'rgba(4, 8, 16, 0.16)', bright: '#7DD3FC', primary: '#0EA5E9', lightFade: 'rgba(243, 248, 255, 0.2)', lightPrimary: '#0284C7' },
  royal_gold: { fade: 'rgba(9, 7, 4, 0.16)', bright: '#FDE047', primary: '#F59E0B', lightFade: 'rgba(255, 251, 240, 0.2)', lightPrimary: '#D97706' },
  violet_storm: { fade: 'rgba(7, 4, 12, 0.16)', bright: '#D8B4FE', primary: '#A855F7', lightFade: 'rgba(249, 245, 255, 0.2)', lightPrimary: '#9333EA' },
  sunset_blaze: { fade: 'rgba(12, 6, 3, 0.16)', bright: '#FDBA74', primary: '#F97316', lightFade: 'rgba(255, 247, 240, 0.2)', lightPrimary: '#EA580C' },
  arctic_ice: { fade: 'rgba(3, 10, 11, 0.16)', bright: '#5EEAD4', primary: '#14B8A6', lightFade: 'rgba(242, 250, 249, 0.2)', lightPrimary: '#0D9488' },
  neon_lime: { fade: 'rgba(5, 9, 3, 0.16)', bright: '#BEF264', primary: '#84CC16', lightFade: 'rgba(246, 251, 240, 0.2)', lightPrimary: '#65A30D' },
  obsidian_rose: { fade: 'rgba(10, 4, 8, 0.16)', bright: '#F9A8D4', primary: '#EC4899', lightFade: 'rgba(255, 244, 249, 0.2)', lightPrimary: '#DB2777' },
  cobalt_stealth: { fade: 'rgba(4, 5, 13, 0.16)', bright: '#A5B4FC', primary: '#6366F1', lightFade: 'rgba(243, 244, 255, 0.2)', lightPrimary: '#4F46E5' },
  pure_white: { fade: 'rgba(243, 245, 249, 0.24)', bright: '#60A5FA', primary: '#2563EB', lightFade: 'rgba(243, 245, 249, 0.28)', lightPrimary: '#2563EB' },
};

export function BinaryRain({
  opacity = 0.22,
  theme = 'emerald_ops',
  isDark = true,
}: {
  opacity?: number;
  theme?: AppThemeId;
  isDark?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef(RAIN_PALETTES[theme] || RAIN_PALETTES.emerald_ops);
  const isDarkRef = useRef(isDark);

  useEffect(() => {
    paletteRef.current = RAIN_PALETTES[theme] || RAIN_PALETTES.emerald_ops;
    isDarkRef.current = isDark;
  }, [theme, isDark]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mediaQuery.matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const fontSize = 14;
    let columns = Math.ceil(width / fontSize);
    let drops = Array.from({ length: columns }, () => Math.floor(Math.random() * -40));

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      columns = Math.ceil(width / fontSize);
      drops = Array.from({ length: columns }, (_, i) =>
        i < drops.length ? drops[i] : Math.floor(Math.random() * -40)
      );
    };

    window.addEventListener('resize', handleResize);

    let lastTime = 0;
    const frameInterval = 55;

    const render = (timestamp: number) => {
      animationFrameId = window.requestAnimationFrame(render);
      if (timestamp - lastTime < frameInterval) return;
      lastTime = timestamp;

      const palette = paletteRef.current;
      const dark = isDarkRef.current;
      ctx.fillStyle = dark ? palette.fade : palette.lightFade;
      ctx.fillRect(0, 0, width, height);

      ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;

      for (let i = 0; i < drops.length; i += 1) {
        const bit = Math.random() > 0.5 ? '1' : '0';
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        ctx.fillStyle = dark
          ? Math.random() > 0.85
            ? palette.bright
            : palette.primary
          : palette.lightPrimary;
        ctx.fillText(bit, x, y);

        if (y > height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i] += 1;
      }
    };

    animationFrameId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ opacity }}
      className="fixed inset-0 pointer-events-none z-0"
    />
  );
}
