import React, { useEffect, useRef, useState } from 'react';

interface ContinuousTickerTrackProps {
  children: React.ReactNode;
  speedPxPerSec?: number;
  paused?: boolean;
  className?: string;
}

/**
 * Hardware-accelerated continuous horizontal ticker powered by requestAnimationFrame.
 * - Scrolls smoothly even when only 2–4 items are present (duplicates track seamlessly).
 * - Never resets or stutters when live 3-second SSE market ticks re-render children.
 * - Pauses instantly on hover or explicit pause toggle.
 */
export const ContinuousTickerTrack: React.FC<ContinuousTickerTrackProps> = ({
  children,
  speedPxPerSec = 52,
  paused = false,
  className = '',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const offsetRef = useRef<number>(0);
  const [hovered, setHovered] = useState(false);

  const pausedRef = useRef(paused || hovered);
  pausedRef.current = paused || hovered;

  const speedRef = useRef(speedPxPerSec);
  speedRef.current = speedPxPerSec;

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const el = trackRef.current;
      if (el) {
        const halfWidth = el.scrollWidth / 2;
        if (halfWidth > 20) {
          if (!pausedRef.current) {
            offsetRef.current += speedRef.current * dt;
          }
          if (offsetRef.current >= halfWidth) {
            offsetRef.current = offsetRef.current % halfWidth;
          }
          el.style.transform = `translate3d(-${offsetRef.current.toFixed(1)}px, 0, 0)`;
        }
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      className={`flex-1 min-w-0 overflow-hidden h-full flex items-center ${className}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div
        ref={trackRef}
        className="flex items-center w-max will-change-transform"
      >
        <div className="flex items-center shrink-0">{children}</div>
        <div className="flex items-center shrink-0" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
};
