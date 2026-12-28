import { useEffect, useRef, type ReactNode } from 'react';

/** Scrolls to what was just opened, but only when it opened out of sight. */
export function Reveal({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // One frame later, so a list or chart above it has its final height.
    const frame = requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      const { top } = el.getBoundingClientRect();
      if (top >= 0 && top < window.innerHeight * 0.6) return;
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [id]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
