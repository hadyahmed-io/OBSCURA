import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn.js';
import { CheckIcon } from './icons.js';

export interface CopyableHashProps {
  hash: string;
  truncate?: number;
  label?: string;
  className?: string;
}

/** A file's fingerprint. Selecting it copies the whole value, even when shortened. */
export function CopyableHash({
  hash,
  truncate,
  label = 'SHA-256 fingerprint',
  className,
}: CopyableHashProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const display =
    truncate && hash.length > truncate * 2 + 2
      ? `${hash.slice(0, truncate)}…${hash.slice(-Math.min(6, truncate))}`
      : hash;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(hash);
      setState('copied');
    } catch {
      setState('failed');
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 1800);
  };

  return (
    <button
      type="button"
      onClick={(e) => void handleCopy(e)}
      title={`Copy ${label}: ${hash}`}
      aria-label={`Copy ${label}`}
      className={cn(
        'inline-flex min-h-7 max-w-full items-center gap-2 rounded-md border border-line bg-ground px-2 py-1 text-left font-mono text-2xs text-soft transition-colors hover:border-edge hover:text-ink',
        className,
      )}
    >
      <span className={truncate ? 'truncate' : 'break-all'}>{display}</span>
      <span role="status" className="shrink-0 font-sans font-medium text-accent">
        {state === 'copied' ? (
          <span className="inline-flex items-center gap-1">
            <CheckIcon className="h-3 w-3" />
            Copied
          </span>
        ) : state === 'failed' ? (
          'Could not copy'
        ) : (
          <span aria-hidden="true">Copy</span>
        )}
      </span>
    </button>
  );
}
