import { useEffect, useState } from 'react';

interface TypewriterTextProps {
  lines: string[];
  speedMs?: number;
  lineDelayMs?: number;
  className?: string;
}

export function TypewriterText({
  lines,
  speedMs = 28,
  lineDelayMs = 280,
  className = '',
}: TypewriterTextProps) {
  const [displayedLines, setDisplayedLines] = useState<string[]>(() =>
    lines.map(() => '')
  );
  const [activeLine, setActiveLine] = useState(0);
  const [isDone, setIsDone] = useState(false);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplayedLines(lines);
      setActiveLine(Math.max(0, lines.length - 1));
      setIsDone(true);
      return;
    }

    let cancelled = false;
    setDisplayedLines(lines.map(() => ''));
    setActiveLine(0);
    setIsDone(false);

    let lineIdx = 0;
    let charIdx = 0;
    let timerId: number | undefined;

    const step = () => {
      if (cancelled) return;
      if (lineIdx >= lines.length) {
        setIsDone(true);
        return;
      }

      const targetLine = lines[lineIdx];
      if (charIdx <= targetLine.length) {
        const currentSlice = targetLine.slice(0, charIdx);
        setActiveLine(lineIdx);
        setDisplayedLines((prev) => {
          const next = [...prev];
          next[lineIdx] = currentSlice;
          return next;
        });
        charIdx += 1;
        timerId = window.setTimeout(step, speedMs);
      } else {
        lineIdx += 1;
        charIdx = 0;
        timerId = window.setTimeout(step, lineDelayMs);
      }
    };

    timerId = window.setTimeout(step, 120);

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [lines, speedMs, lineDelayMs]);

  return (
    <div className={className}>
      {displayedLines.map((text, idx) => {
        const showCursor = !isDone && idx === activeLine;
        const showEndCursor = isDone && idx === lines.length - 1;
        return (
          <div key={idx} className="min-h-[1.5em]">
            <span>{text}</span>
            {(showCursor || showEndCursor) && (
              <span
                aria-hidden="true"
                className="inline-block w-2 h-[1em] bg-emerald-400 align-middle ml-1 cursor-blink"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
