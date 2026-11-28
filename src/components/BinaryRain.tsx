import { useEffect, useRef } from 'react';

export function BinaryRain({ opacity = 0.22 }: { opacity?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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

      ctx.fillStyle = 'rgba(4, 8, 7, 0.16)';
      ctx.fillRect(0, 0, width, height);

      ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;

      for (let i = 0; i < drops.length; i += 1) {
        const bit = Math.random() > 0.5 ? '1' : '0';
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        ctx.fillStyle = Math.random() > 0.85 ? '#6EE7B7' : '#10B981';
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
