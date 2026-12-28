import { cn } from '@obscura/ui';

/** A camera obscura from the side: light crosses at the pinhole and lands upside down. */
export function ObscuraMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
      className={cn('shrink-0', className)}
    >
      <path d="M13 13.5V6h15v20H13v-7.5" />
      <path d="M4 7l24 15.5M4 25L28 9.5" strokeWidth="1.5" />
    </svg>
  );
}

function Harbour() {
  return (
    <g>
      {/* lighthouse */}
      <path d="M46 170l7-92h22l7 92M49 134h30M51.5 104h25" />
      <path d="M50 78h28M54 78V62h20v16M54 62l10-11 10 11M64 51v-8" />
      <path d="M64 62v16" />
      {/* ship */}
      <path d="M108 146h92l-12 24h-70z" />
      <path d="M120 146v-14h18v14M138 146v-14h18v14M129 132v-14h18v14M168 146v-34h16v34M168 122h16M176 112V96" />
      {/* water */}
      <path d="M20 170h200M34 180h38M92 180h54M170 180h34M58 190h30M124 190h52" />
    </g>
  );
}

/** The scene on the left, and the same scene as a camera obscura shows it, turned half a turn. */
export function CameraObscuraDrawing({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 640 280"
      role="img"
      aria-label="Light from a harbour passes through a pinhole and appears upside down on the wall of a dark room."
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
      className={className}
    >
      <g transform="translate(0 20)">
        <Harbour />
      </g>
      <g strokeWidth="1" strokeDasharray="5 5" opacity="0.75">
        <path d="M64 63L330 140L580 212" />
        <path d="M176 116L330 140L484 164" />
        <path d="M58 210L330 140L602 70" />
      </g>
      <path d="M330 134V22h296v236H330V146" strokeWidth="3" />
      <g transform="translate(645 260) rotate(180)" opacity="0.92">
        <Harbour />
      </g>
    </svg>
  );
}
