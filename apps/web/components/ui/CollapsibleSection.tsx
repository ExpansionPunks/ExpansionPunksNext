"use client";

import { useState, type ReactNode } from "react";

/**
 * A page section that starts closed: the title is a button, and the content is
 * only mounted once opened, so work it does (reading a contract) waits for the reader.
 */
export function CollapsibleSection({ id, title, lead, children }: {
  id: string;
  title: string;
  lead?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panel = `${id}-panel`;
  return (
    <section className="section wrap section-collapsible" id={id}>
      <h2>
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)}>
          {title}
          <span aria-hidden="true">{open ? "−" : "+"}</span>
        </button>
      </h2>
      {lead ? <p className="section-lead">{lead}</p> : null}
      <div id={panel} hidden={!open}>
        {open ? children : null}
      </div>
    </section>
  );
}
