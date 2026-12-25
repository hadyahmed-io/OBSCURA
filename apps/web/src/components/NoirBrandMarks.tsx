import { cn } from '@obscura/ui';

/**
 * Signature OBSCURA Crimson Reticle brand emblem.
 */
export function ObscuraReticleLogo({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 36"
      fill="none"
      className={cn('h-8 w-8 shrink-0', className)}
    >
      <circle cx="18" cy="18" r="14.5" stroke="#C6283D" strokeOpacity="0.28" strokeWidth="1" />
      <circle cx="18" cy="18" r="10.5" stroke="#C6283D" strokeWidth="1.65" />
      <circle
        cx="18"
        cy="18"
        r="5.5"
        stroke="#C6283D"
        strokeOpacity="0.88"
        strokeWidth="1.35"
        strokeDasharray="2.5 2"
      />
      <circle cx="18" cy="18" r="2.2" fill="#C6283D" />
      <path
        d="M18 2.5V8.5M18 27.5V33.5M2.5 18H8.5M27.5 18H33.5"
        stroke="#C6283D"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Subtle optical precision reticle watermark for the Command Center hero canvas.
 */
export function NoirHeroReticle({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 260 260"
      fill="none"
      className={cn('pointer-events-none select-none', className)}
    >
      <defs>
        <radialGradient id="obscura-reticle-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#C6283D" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#C6283D" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#C6283D" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="130" cy="130" r="122" fill="url(#obscura-reticle-glow)" />
      <circle cx="130" cy="130" r="92" stroke="#C6283D" strokeOpacity="0.32" strokeWidth="1" />
      <circle
        cx="130"
        cy="130"
        r="68"
        stroke="#C6283D"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeDasharray="3 4"
      />
      <circle cx="130" cy="130" r="40" stroke="#C6283D" strokeOpacity="0.4" strokeWidth="1" />
      <circle cx="130" cy="130" r="14" stroke="#C6283D" strokeOpacity="0.55" strokeWidth="1.1" />
      <circle cx="130" cy="130" r="2.5" fill="#C6283D" fillOpacity="0.7" />
      <path
        d="M130 16V62M130 198V244M16 130H62M198 130H244"
        stroke="#C6283D"
        strokeOpacity="0.4"
        strokeWidth="1"
      />
      <path
        d="M52 52L76 76M184 184L208 208M208 52L184 76M76 184L52 208"
        stroke="#C6283D"
        strokeOpacity="0.22"
        strokeWidth="0.9"
      />
    </svg>
  );
}

/**
 * Restrained atmospheric cartographic backdrop (purely decorative reference grid,
 * never asserts synthetic incident pins when no geographic records exist).
 */
export function NoirWorldCartography({
  hasActiveCases,
  className,
}: {
  hasActiveCases?: boolean;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 420 200"
      fill="none"
      className={cn('w-full h-full select-none', className)}
    >
      {/* Fine cartographic graticule */}
      <g stroke="#252A36" strokeOpacity="0.42" strokeWidth="0.7">
        <line x1="0" y1="40" x2="420" y2="40" />
        <line x1="0" y1="80" x2="420" y2="80" />
        <line x1="0" y1="120" x2="420" y2="120" />
        <line x1="0" y1="160" x2="420" y2="160" />
        <line x1="70" y1="0" x2="70" y2="200" />
        <line x1="140" y1="0" x2="140" y2="200" />
        <line x1="210" y1="0" x2="210" y2="200" />
        <line x1="280" y1="0" x2="280" y2="200" />
        <line x1="350" y1="0" x2="350" y2="200" />
      </g>

      {/* Stylized dark-slate continental silhouettes */}
      <g fill="#2A3244" fillOpacity="0.58" stroke="#3D465C" strokeOpacity="0.45" strokeWidth="0.6">
        {/* North America */}
        <path d="M24 38 L58 26 L98 30 L118 46 L108 66 L90 74 L86 92 L72 98 L64 84 L48 80 L34 62 Z" />
        {/* Greenland */}
        <path d="M116 18 L146 14 L152 30 L132 36 L118 28 Z" />
        {/* South America */}
        <path d="M88 106 L112 108 L128 128 L120 156 L104 182 L94 178 L92 146 L82 126 Z" />
        {/* Europe */}
        <path d="M178 36 L208 28 L234 34 L236 52 L214 62 L192 64 L178 54 Z" />
        {/* Africa */}
        <path d="M174 74 L212 72 L236 88 L232 118 L216 154 L198 158 L184 128 L170 100 Z" />
        {/* Asia */}
        <path d="M236 32 L292 24 L354 34 L368 58 L346 82 L318 96 L284 96 L264 82 L240 72 Z" />
        {/* SE Asia / Islands */}
        <path d="M312 104 L334 108 L344 118 L322 120 Z" />
        {/* Australia */}
        <path d="M326 132 L364 130 L376 152 L360 168 L334 164 L322 148 Z" />
      </g>

      {/* Subtle analytical arc paths (pure cartographic texture) */}
      <g stroke="#C6283D" strokeOpacity={hasActiveCases ? '0.32' : '0.16'} strokeWidth="0.85" strokeDasharray="3 3">
        <path d="M88 64 Q142 36 196 48" />
        <path d="M196 48 Q254 44 316 66" />
        <path d="M196 48 Q204 90 212 116" />
      </g>

      {/* Subtle coordinate reference ticks */}
      <g fill="#6E778B" fontFamily="JetBrains Mono, monospace" fontSize="7.5">
        <text x="8" y="14">60°N</text>
        <text x="8" y="192">45°S · WGS84</text>
        <text x="348" y="192">ARCHIVE GRID</text>
      </g>
    </svg>
  );
}

/**
 * Cryptographic SHA-256 integrity pedestal / fingerprint matrix SVG matching reference.
 */
export function NoirIntegritySeal({
  active = false,
  className,
}: {
  active?: boolean;
  className?: string;
}) {
  const accent = active ? '#35B99A' : '#658DDB';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 132 118"
      fill="none"
      className={cn('h-24 w-28 shrink-0 select-none', className)}
    >
      <defs>
        <radialGradient id="obscura-seal-glow" cx="50%" cy="46%" r="48%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="66" cy="54" rx="52" ry="44" fill="url(#obscura-seal-glow)" />

      {/* Isometric forensic vault pedestal */}
      <path
        d="M66 72 L114 91 L66 110 L18 91 Z"
        fill="#0D131F"
        stroke={accent}
        strokeOpacity="0.45"
        strokeWidth="1.1"
      />
      <path
        d="M66 78 L100 91 L66 104 L32 91 Z"
        fill="#111A29"
        stroke={accent}
        strokeOpacity="0.7"
        strokeWidth="1"
      />

      {/* Concentric biometric / cryptographic digest ridges */}
      <g stroke={accent} strokeLinecap="round" strokeWidth="1.65">
        <path d="M44 58 C44 37, 88 37, 88 58" strokeOpacity="0.45" />
        <path d="M49 62 C49 41, 83 41, 83 62 C83 70, 79 76, 75 80" strokeOpacity="0.65" />
        <path d="M54 66 C54 46, 78 46, 78 65 C78 73, 73 79, 68 83" strokeOpacity="0.82" />
        <path d="M59 68 C59 51, 73 51, 73 66 C73 73, 69 78, 64 81" strokeOpacity="0.95" />
        <path d="M64 60 C64 56, 68 56, 68 62 C68 69, 64 74, 60 77" strokeOpacity="1" />
        <path d="M46 68 C48 73, 52 77, 56 80" strokeOpacity="0.55" />
      </g>

      {/* Corner registration brackets */}
      <g stroke="#9299A8" strokeOpacity="0.4" strokeWidth="1">
        <path d="M26 24 H34 M26 24 V32" />
        <path d="M106 24 H98 M106 24 V32" />
      </g>
    </svg>
  );
}

/**
 * Sidebar bottom crimson atmospheric horizon emblem.
 */
export function NoirSidebarHorizon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 68"
      fill="none"
      preserveAspectRatio="xMidYMax slice"
      className={cn('pointer-events-none select-none w-full h-full', className)}
    >
      <defs>
        <radialGradient id="obscura-horizon-crimson" cx="50%" cy="115%" r="82%">
          <stop offset="0%" stopColor="#C6283D" stopOpacity="0.48" />
          <stop offset="48%" stopColor="#701D2A" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#090B10" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="220" height="68" fill="url(#obscura-horizon-crimson)" />
      <ellipse
        cx="110"
        cy="86"
        rx="116"
        ry="48"
        fill="#07080C"
        stroke="#C6283D"
        strokeOpacity="0.5"
        strokeWidth="1"
      />
      <ellipse
        cx="110"
        cy="92"
        rx="98"
        ry="38"
        stroke="#C6283D"
        strokeOpacity="0.2"
        strokeWidth="0.7"
        strokeDasharray="2 3"
      />
    </svg>
  );
}
