"use client";

import { useState, type CSSProperties, type ReactNode } from "react";

export type StageItem = {
  key: string;
  label: ReactNode;
  detail?: ReactNode;
  thumb: ReactNode;
  /** What the big image shows while this row is chosen. */
  stage: ReactNode;
};

/**
 * The record's big image, with a list under it like the Layers view. Hovering or
 * focusing a row previews it on the big image; clicking a row keeps it there.
 */
export function StageList({ items, initial, hint, children }: {
  items: StageItem[];
  initial: string;
  hint: string;
  children?: ReactNode;
}) {
  const [pinned, setPinned] = useState(initial);
  const [preview, setPreview] = useState<string | null>(null);
  const shown = items.find((item) => item.key === (preview ?? pinned)) ?? items[0];

  return (
    <figure className="cat-layers">
      <div className="cat-stack" style={{ "--k": 20 } as CSSProperties}>
        {shown.stage}
      </div>
      <figcaption>
        <span className="small secondary">{hint}</span>
        <ol className="cat-layer-list cat-stage-list" onMouseLeave={() => setPreview(null)}>
          {items.map((item) => (
            <li
              key={item.key}
              tabIndex={0}
              data-highlighted={item.key === shown.key}
              aria-current={item.key === pinned ? "true" : undefined}
              onMouseEnter={() => setPreview(item.key)}
              onFocus={() => setPreview(item.key)}
              onBlur={() => setPreview(null)}
              onClick={() => setPinned(item.key)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setPinned(item.key);
                }
              }}
            >
              {item.thumb}
              <span>{item.label}</span>
              {item.detail ? <span className="secondary small">{item.detail}</span> : null}
            </li>
          ))}
        </ol>
        {children}
      </figcaption>
    </figure>
  );
}
