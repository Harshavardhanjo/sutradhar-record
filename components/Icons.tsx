// A small outline icon set (Phosphor-style strokes) so controls use SVG icons, not text glyphs.
// Icons beside visible text are decorative: aria-hidden. Icon-only buttons must carry their own aria-label.
type P = { className?: string };
const base = (className = "h-[1.1em] w-[1.1em]") => ({ className, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true });

export const IconPlay = ({ className }: P) => (
  <svg {...base(className)} fill="currentColor" stroke="none">
    <path d="M7 4.5v15l13-7.5z" />
  </svg>
);
export const IconPause = ({ className }: P) => (
  <svg {...base(className)} fill="currentColor" stroke="none">
    <rect x="6" y="4.5" width="4" height="15" rx="1" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" />
  </svg>
);
export const IconRec = ({ className }: P) => (
  <svg {...base(className)} fill="currentColor" stroke="none">
    <circle cx="12" cy="12" r="6" />
  </svg>
);
export const IconArrowRight = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const IconArrowLeft = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
);
export const IconReplay = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 4v5h5" />
  </svg>
);
export const IconCheck = ({ className }: P) => (
  <svg {...base(className)} strokeWidth={3}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
export const IconX = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
