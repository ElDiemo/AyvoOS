/**
 * Small monochrome icons of Zákazníci (the owner's design, 2026-12-20): a hotel, a facility
 * (one generic sign for every facility type; no per-type icons are recorded), search, plus and
 * chevron. Decorative only (aria-hidden); the text next to them names everything.
 */
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export function HotelIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg {...base} className={className}>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10.5 21v-3h3v3" />
    </svg>
  );
}

export function FacilityIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg {...base} className={className}>
      <path d="M3 21h18M5 21V9l7-5 7 5v12" />
      <path d="M9.5 21v-5h5v5M9 11h.01M15 11h.01" />
    </svg>
  );
}

export function SearchIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg {...base} className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4-4" />
    </svg>
  );
}

export function PlusIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg {...base} className={className}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function BackIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg {...base} className={className}>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}

export function ArrowUpRightIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg {...base} className={className}>
      <path d="M7 17 17 7M8 7h9v9" />
    </svg>
  );
}

/** The icon tile in front of a name (list rows, detail heading, types). */
export function KindTile({ kind, large = false }: { kind: 'HOTEL' | 'FACILITY'; large?: boolean }) {
  const Icon = kind === 'HOTEL' ? HotelIcon : FacilityIcon;
  return (
    <span
      className={
        large
          ? 'flex size-12 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-800'
          : 'flex size-9 shrink-0 items-center justify-center rounded-md bg-stone-100 text-stone-700'
      }
    >
      <Icon className={large ? 'size-6' : 'size-4'} />
    </span>
  );
}
