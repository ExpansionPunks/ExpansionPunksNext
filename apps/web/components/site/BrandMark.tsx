/**
 * Crisp 24x24 pixel-grid BrandMark for ExpansionPunks onchain:
 * signature amber ground (#ffbf00), architectural pixel X in ink (#141414),
 * and a single corner pixel registration mark referencing the 24x24 canvas.
 */
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect width="12" height="12" fill="#ffbf00" />
      {/* 1px top-right corner pixel accent for onchain permanence */}
      <rect x="10" y="1" width="1" height="1" fill="#141414" />
      {/* Bold pixel X centered on the grid */}
      <rect x="2" y="2" width="2" height="2" fill="#141414" />
      <rect x="8" y="2" width="2" height="2" fill="#141414" />
      <rect x="3" y="3" width="2" height="2" fill="#141414" />
      <rect x="7" y="3" width="2" height="2" fill="#141414" />
      <rect x="5" y="5" width="2" height="2" fill="#141414" />
      <rect x="3" y="7" width="2" height="2" fill="#141414" />
      <rect x="7" y="7" width="2" height="2" fill="#141414" />
      <rect x="2" y="8" width="2" height="2" fill="#141414" />
      <rect x="8" y="8" width="2" height="2" fill="#141414" />
      {/* Crisp hairline frame */}
      <path d="M0.5 0.5H11.5V11.5H0.5Z" stroke="#141414" strokeOpacity="0.18" strokeWidth="0.5" />
    </svg>
  );
}
