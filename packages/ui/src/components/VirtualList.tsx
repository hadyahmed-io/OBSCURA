import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  offsetTop: number;
  totalHeight: number;
}

/**
 * Pure window calculation for fixed-height virtual scrolling.
 * Independently testable without a DOM.
 */
export function computeVirtualWindow(params: {
  itemCount: number;
  itemHeight: number;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
}): VirtualWindow {
  const { itemCount, itemHeight, scrollTop, viewportHeight } = params;
  const overscan = Math.max(0, params.overscan ?? 4);
  if (itemCount <= 0 || itemHeight <= 0) {
    return { startIndex: 0, endIndex: -1, offsetTop: 0, totalHeight: 0 };
  }

  const totalHeight = itemCount * itemHeight;
  const clampedScroll = Math.max(0, Math.min(scrollTop, Math.max(0, totalHeight - viewportHeight)));
  const rawStart = Math.floor(clampedScroll / itemHeight);
  const visibleCount = Math.ceil(Math.max(itemHeight, viewportHeight) / itemHeight);

  const startIndex = Math.max(0, rawStart - overscan);
  const endIndex = Math.min(itemCount - 1, rawStart + visibleCount + overscan);

  return {
    startIndex,
    endIndex,
    offsetTop: startIndex * itemHeight,
    totalHeight,
  };
}

export interface VirtualListProps<T> {
  items: readonly T[];
  itemHeight: number;
  height: number;
  overscan?: number;
  /**
   * Below this threshold, items render normally without nested scroll boxing
   * unless `alwaysVirtualize` is explicitly true.
   */
  virtualizeAbove?: number;
  alwaysVirtualize?: boolean;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
  'aria-label'?: string;
}

export function VirtualList<T>({
  items,
  itemHeight,
  height,
  overscan = 5,
  virtualizeAbove = 40,
  alwaysVirtualize = false,
  getKey,
  renderItem,
  className,
  'aria-label': ariaLabel,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(height);

  const shouldVirtualize = alwaysVirtualize || items.length > virtualizeAbove;

  useEffect(() => {
    setViewportHeight(height);
  }, [height]);

  useEffect(() => {
    if (!shouldVirtualize) return;
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.height > 0) {
        setViewportHeight(entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [shouldVirtualize]);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  }, []);

  const win = useMemo(
    () =>
      computeVirtualWindow({
        itemCount: items.length,
        itemHeight,
        scrollTop,
        viewportHeight,
        overscan,
      }),
    [items.length, itemHeight, scrollTop, viewportHeight, overscan],
  );

  if (!shouldVirtualize) {
    return (
      <div className={className} role="list" aria-label={ariaLabel}>
        {items.map((item, idx) => (
          <div key={getKey(item, idx)} role="listitem">
            {renderItem(item, idx)}
          </div>
        ))}
      </div>
    );
  }

  const visibleSlice =
    win.endIndex >= win.startIndex ? items.slice(win.startIndex, win.endIndex + 1) : [];

  return (
    <div
      ref={containerRef}
      role="list"
      aria-label={ariaLabel}
      onScroll={handleScroll}
      style={{ height }}
      className={cn('overflow-y-auto relative will-change-scroll', className)}
    >
      <div style={{ height: win.totalHeight, position: 'relative' }}>
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            transform: `translateY(${win.offsetTop}px)`,
          }}
        >
          {visibleSlice.map((item, localIdx) => {
            const index = win.startIndex + localIdx;
            return (
              <div key={getKey(item, index)} role="listitem" style={{ minHeight: itemHeight }}>
                {renderItem(item, index)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
