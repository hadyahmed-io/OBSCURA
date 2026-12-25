import { useState } from 'react';
import { cn } from '../lib/cn.js';

export interface CopyableHashProps {
  hash: string;
  truncate?: number;
  label?: string;
  showLabel?: boolean;
  verified?: boolean;
  className?: string;
}

export function CopyableHash({
  hash,
  truncate,
  label = 'SHA-256',
  showLabel = true,
  verified,
  className,
}: CopyableHashProps) {
  const [copied, setCopied] = useState(false);

  const display =
    truncate && hash.length > truncate * 2 + 2
      ? `${hash.slice(0, truncate)}…${hash.slice(-Math.min(6, truncate))}`
      : hash;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={(e) => void handleCopy(e)}
      title={`Click to copy full ${label} digest: ${hash}`}
      aria-label={copied ? `${label} copied` : `Copy ${label} hash`}
      className={cn(
        'group inline-flex items-center gap-1.5 rounded-[5px] border border-[#252A36] bg-[#090B10] px-2 py-1 font-mono text-[11px] text-[#B8C0CE] hover:border-[#394154] hover:text-[#E8EAF0] transition-colors cursor-pointer max-w-full',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-1.5 w-1.5 rounded-full shrink-0',
          verified === true
            ? 'bg-[#35B99A]'
            : verified === false
              ? 'bg-[#C6283D]'
              : 'bg-[#658DDB]',
        )}
      />
      {showLabel && (
        <span className="text-[10px] text-[#7D8596] shrink-0">{label}:</span>
      )}
      <span className="truncate select-all">{display}</span>
      <span className="shrink-0 text-[10px] font-sans font-medium text-[#7D8596] group-hover:text-[#94B5F0]">
        {copied ? 'Copied' : 'Copy'}
      </span>
    </button>
  );
}
