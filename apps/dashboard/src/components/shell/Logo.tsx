/**
 * The hiveit mark, inline so it follows the current text colour. The accent
 * dot uses the theme's `--accent` token. Source of truth: assets/brand/icon.svg.
 */
export function Logo({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 512 512" aria-hidden className={className} focusable="false">
      <path fill="currentColor" d="M124 64H208V220H388V448H304V304H208V448H124Z" />
      <circle fill="var(--accent)" cx="346" cy="142" r="42" />
    </svg>
  );
}
