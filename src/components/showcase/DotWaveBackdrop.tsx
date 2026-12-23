import { cn } from "../../lib/cn";

/** Crisp dotted-wave artwork used behind the Glass Lab. The beaded ribbons
 *  make refraction, lensing and blur immediately visible through the glass. */
export function DotWaveBackdrop({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 760"
      preserveAspectRatio="xMidYMid slice"
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
    >
      <defs>
        <linearGradient id="dwb-base" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1d1533" />
          <stop offset="50%" stopColor="#110e1c" />
          <stop offset="100%" stopColor="#081118" />
        </linearGradient>
        <radialGradient id="dwb-glow-a" cx="18%" cy="12%" r="55%">
          <stop offset="0%" stopColor="#7c3aed" stopOpacity=".55" />
          <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="dwb-glow-b" cx="86%" cy="80%" r="55%">
          <stop offset="0%" stopColor="#0ea5e9" stopOpacity=".35" />
          <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="dwb-glow-c" cx="55%" cy="42%" r="42%">
          <stop offset="0%" stopColor="#fb7185" stopOpacity=".18" />
          <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="dwb-teal" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#2dd4bf" />
          <stop offset="45%" stopColor="#fde68a" />
          <stop offset="100%" stopColor="#60a5fa" />
        </linearGradient>
        <linearGradient id="dwb-gold" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="50%" stopColor="#fb7185" />
          <stop offset="100%" stopColor="#a78bfa" />
        </linearGradient>
        <linearGradient id="dwb-pink" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fb7185" />
          <stop offset="48%" stopColor="#c084fc" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
        <linearGradient id="dwb-violet" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8b5cf6" />
          <stop offset="50%" stopColor="#ec4899" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id="dwb-blue" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="55%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
        <pattern id="dwb-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.15" fill="#ffffff" fillOpacity=".16" />
        </pattern>
        <pattern id="dwb-grid-warm" width="60" height="60" patternUnits="userSpaceOnUse">
          <circle cx="6" cy="6" r="1.8" fill="#fde68a" fillOpacity=".18" />
        </pattern>
      </defs>

      <rect width="1200" height="760" fill="url(#dwb-base)" />
      <rect width="1200" height="760" fill="url(#dwb-glow-a)" />
      <rect width="1200" height="760" fill="url(#dwb-glow-b)" />
      <rect width="1200" height="760" fill="url(#dwb-glow-c)" />
      <rect width="1200" height="760" fill="url(#dwb-grid)" />
      <rect width="1200" height="760" fill="url(#dwb-grid-warm)" />

      <g fill="none" strokeLinecap="round">
        <path
          d="M-90 124 C 140 -8 310 180 560 110 S 920 -20 1290 96"
          stroke="url(#dwb-gold)"
          strokeWidth="8"
          strokeDasharray="1 12"
          opacity=".55"
        />
        <path
          d="M-90 206 C 110 58 280 324 510 228 S 850 48 1290 188"
          stroke="url(#dwb-teal)"
          strokeWidth="19"
          strokeDasharray="1 17"
        />
        <path
          d="M-80 286 C 150 148 330 398 590 292 S 960 126 1280 258"
          stroke="url(#dwb-gold)"
          strokeWidth="13"
          strokeDasharray="1 14"
          opacity=".85"
        />
        <path
          d="M-70 366 C 190 240 380 470 640 370 S 980 220 1300 336"
          stroke="url(#dwb-blue)"
          strokeWidth="9"
          strokeDasharray="1 11"
          opacity=".62"
        />
        <path
          d="M-70 432 C 170 288 400 558 690 406 S 1040 274 1300 382"
          stroke="url(#dwb-pink)"
          strokeWidth="23"
          strokeDasharray="1 19"
          opacity=".8"
        />
        <path
          d="M-90 520 C 190 400 400 610 660 490 S 1010 360 1300 470"
          stroke="url(#dwb-teal)"
          strokeWidth="11"
          strokeDasharray="1 13"
          opacity=".6"
        />
        <path
          d="M-90 566 C 210 448 440 700 770 548 S 1080 420 1300 506"
          stroke="url(#dwb-violet)"
          strokeWidth="15"
          strokeDasharray="1 13"
          opacity=".88"
        />
        <path
          d="M-90 602 C 180 500 390 690 670 574 S 1020 460 1300 552"
          stroke="url(#dwb-pink)"
          strokeWidth="26"
          strokeDasharray="1 18"
          opacity=".72"
        />
        <path
          d="M-40 646 C 190 560 420 720 720 610 S 1050 520 1300 584"
          stroke="url(#dwb-gold)"
          strokeWidth="14"
          strokeDasharray="1 12"
          opacity=".78"
        />
        <path
          d="M-70 672 C 220 580 470 760 760 636 S 1080 566 1300 664"
          stroke="url(#dwb-teal)"
          strokeWidth="18"
          strokeDasharray="1 15"
          opacity=".75"
        />
        <path
          d="M-40 694 C 240 548 530 790 830 646 S 1100 546 1300 634"
          stroke="url(#dwb-blue)"
          strokeWidth="12"
          strokeDasharray="1 12"
          opacity=".8"
        />
        <path
          d="M-80 78 C 220 -30 470 150 760 64 S 1060 20 1290 70"
          stroke="url(#dwb-pink)"
          strokeWidth="7"
          strokeDasharray="1 10"
          opacity=".45"
        />
      </g>
    </svg>
  );
}
