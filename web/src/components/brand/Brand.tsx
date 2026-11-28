/**
 * samkoBuilds marks.
 * NOTE: the official sB monogram artwork isn't in the repo yet – this is a type-set stand-in
 * (rounded "s" in Paper, structural "B" in Signal Orange). Drop the official SVG into
 * public/brand/sb-monogram.svg and swap <SbMonogram> for an <img> when available.
 * Rules: no recolouring, stretching, rotating or effects; monogram only below 32px.
 */
export function SbMonogram({ size = 32, title = "samkoBuilds" }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title}>
      <rect width="64" height="64" rx="14" fill="#0d0d0f" />
      <text x="8" y="46" fontFamily="var(--font-montserrat), sans-serif" fontWeight="600" fontSize="34" fill="#f2efe9">
        s
      </text>
      <text x="27" y="47" fontFamily="var(--font-montserrat), sans-serif" fontWeight="800" fontSize="38" fill="#ff6b35">
        B
      </text>
    </svg>
  );
}

/** HomeTech product mark: a 2px-stroke house + signal, outline only (samkoBuilds icon rules). */
export function HomeTechMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 11 12 4l9 7" stroke="#f2efe9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 10v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9" stroke="#f2efe9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9.5 15.5a3.5 3.5 0 0 1 5 0" stroke="#ff6b35" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="17.6" r="0.6" stroke="#ff6b35" strokeWidth="2" />
    </svg>
  );
}

export function BuiltBy({ className = "" }: { className?: string }) {
  return (
    <a
      href="https://samkobuilds.com"
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-2 text-ch-300 transition-colors hover:text-paper ${className}`}
    >
      <SbMonogram size={32} />
      <span className="font-mono text-[11px] uppercase tracking-[0.14em]">Built by samkoBuilds</span>
    </a>
  );
}
