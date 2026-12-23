import paths from "./brand-mark.json";

// Original cowboy silhouette, kept solid for legibility at favicon size.
// Run node apps/web/scripts/build-icons.mjs after changing the paths.
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {Object.entries(paths).map(([fill, d]) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  );
}
