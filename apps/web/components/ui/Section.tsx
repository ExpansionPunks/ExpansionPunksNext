import type { ReactNode } from "react";

type SectionProps = {
  id?: string;
  title?: ReactNode;
  lead?: ReactNode;
  children: ReactNode;
};

/** A page section: a hairline above, a title, then content on the page grid. */
export function Section({ id, title, lead, children }: SectionProps) {
  return (
    <section className="section wrap" id={id}>
      {title ? <h2>{title}</h2> : null}
      {lead ? <p className="section-lead">{lead}</p> : null}
      {children}
    </section>
  );
}
