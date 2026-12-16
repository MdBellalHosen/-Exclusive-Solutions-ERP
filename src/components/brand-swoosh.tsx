/**
 * The two sweeps under the logo, a green line over a navy wave, drawn as a quiet base for the
 * sidebar and the sign-in page. Decoration only.
 */
export function BrandSwoosh({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 400 80" preserveAspectRatio="none" className={className}>
      <path d="M0 80 V58 C 90 40, 190 74, 300 52 C 345 43, 375 36, 400 30 V80 Z" className="fill-brand-600" />
      <path d="M0 48 C 95 28, 195 62, 305 40 C 350 31, 380 24, 400 18" fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-green-600" />
    </svg>
  );
}
