interface FolioLogoProps {
  className?: string;
}

/** Minimal geometric open-spread mark shared consistently across the App and Landing site. */
export function FolioLogo({ className = 'h-5 w-5' }: FolioLogoProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="4" width="20" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <line x1="12" y1="4" x2="12" y2="20" stroke="currentColor" strokeWidth="1.6" />
      <rect x="5" y="7.5" width="4.5" height="6" rx="0.6" fill="currentColor" opacity="0.25" />
      <rect x="14.5" y="7.5" width="4.5" height="4" rx="0.6" fill="currentColor" opacity="0.85" />
      <rect x="14.5" y="13" width="4.5" height="3.5" rx="0.6" fill="currentColor" opacity="0.35" />
    </svg>
  );
}
