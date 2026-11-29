import { useEffect, useRef } from 'react';
import { AppThemeId } from '../lib/types';

const RAIN_PALETTES: Record<
  AppThemeId,
  { fade: string; bright: string; primary: string }
> = {
  emerald_ops: { fade: 'rgba(4, 8, 7, 0.16)', bright: '#6EE7B7', primary: '#10B981' },
  crimson_fury: { fade: 'rgba(11, 4, 6, 0.16)', bright: '#FDA4AF', primary: '#F43F5E' },
  cyber_blue: { fade: 'rgba(4, 8, 16, 0.16)', bright: '#7DD3FC', primary: '#0EA5E9' },
  royal_gold: { fade: 'rgba(9, 7, 4, 0.16)', bright: '#FDE047', primary: '#F59E0B' },
  violet_storm: { fade: 'rgba(7, 4, 12, 0.16)', bright: '#D8B4FE', primary: '#A855F7' },
};

export function BinaryRain({
  opacity = 0.22,
  theme = 'emerald_ops',
}: {
  opacity?: number;
  theme?: AppThemeId;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef(RAIN_PALETTES[theme] || RAIN_PALETTES.emerald_ops);

  useEffect(() => {
    paletteRef.current = RAIN_PALETTES[theme] || RAIN_PALETTES.emerald_ops;
  }, [theme]);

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
      ctx.fillStyle = palette.fade;
      ctx.fillRect(0, 0, width, height);

      ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;

      for (let i = 0; i < drops.length; i += 1) {
        const bit = Math.random() > 0.5 ? '1' : '0';
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        ctx.fillStyle = Math.random() > 0.85 ? palette.bright : palette.primary;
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
