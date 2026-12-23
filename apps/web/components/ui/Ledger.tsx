import type { ReactNode } from "react";

export type LedgerEntry = {
  key: string;
  when: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** "current" gets the one amber marker on the page; "next" is set in secondary ink. */
  state?: "done" | "current" | "next";
};

/** Dates on the left, events on the right. For timelines and provenance. */
export function Ledger({ entries }: { entries: LedgerEntry[] }) {
  return (
    <ol className="ledger">
      {entries.map((entry) => (
        <li key={entry.key} data-state={entry.state ?? "done"}>
          <span className="ledger-when num">{entry.when}</span>
          <div>
            <p className="ledger-title">{entry.title}</p>
            {entry.detail ? <p className="ledger-detail">{entry.detail}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
