import type { ReactNode } from "react";

export type TombstoneRow = { label: string; value: ReactNode };

/** A museum label: label over value, small type, no boxes. */
export function Tombstone({ rows }: { rows: TombstoneRow[] }) {
  return (
    <dl className="tombstone">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
