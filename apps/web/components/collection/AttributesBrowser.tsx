"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatCount, slugify } from "./catalogue";
import { LayerImage } from "./LayerImage";
import { SpriteTile } from "./SpriteTile";

export type AttributeRowData = {
  key: string;
  name: string;
  href: string;
  total: number;
  examples: number[];
  thumb: string | null;
};

export type AttributeGroupData = {
  category: string;
  rows: AttributeRowData[];
};

/**
 * Compact category-switched & searchable attribute table: shows one category at a time
 * (or instant cross-category matches while typing) instead of 96 stacked rows.
 */
export function AttributesBrowser({ groups }: { groups: AttributeGroupData[] }) {
  const [activeCategory, setActiveCategory] = useState(groups[0]?.category ?? "");
  const [query, setQuery] = useState("");

  const trimmed = query.trim().toLowerCase();

  const visibleGroups = useMemo(() => {
    if (!trimmed) {
      return groups.filter((g) => g.category === activeCategory);
    }
    return groups
      .map((g) => ({
        category: g.category,
        rows: g.rows.filter(
          (row) => row.name.toLowerCase().includes(trimmed) || g.category.toLowerCase().includes(trimmed),
        ),
      }))
      .filter((g) => g.rows.length > 0);
  }, [groups, activeCategory, trimmed]);

  return (
    <div className="cat-attributes">
      <div className="cat-attr-controls">
        <div className="cat-attr-pills" role="tablist" aria-label="Attribute categories">
          {groups.map((group) => {
            const active = !trimmed && group.category === activeCategory;
            return (
              <button
                key={group.category}
                type="button"
                role="tab"
                className="cat-attr-pill"
                aria-selected={active}
                data-active={active}
                onClick={() => {
                  setQuery("");
                  setActiveCategory(group.category);
                }}
              >
                {group.category}{" "}
                <span className="num secondary">({group.rows.length})</span>
              </button>
            );
          })}
        </div>

        <label className="cat-attr-search">
          <span className="visually-hidden">Filter attributes</span>
          <input
            type="search"
            className="text-input"
            placeholder="Filter attributes (e.g. Tiara, Hoodie)…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>

      {visibleGroups.length === 0 ? (
        <p className="secondary">No attributes match &ldquo;{query.trim()}&rdquo;.</p>
      ) : (
        visibleGroups.map((group) => (
          <section key={group.category} aria-labelledby={`attr-${slugify(group.category)}`}>
            <h3 id={`attr-${slugify(group.category)}`}>{group.category}</h3>
            <table className="cat-table">
              <thead>
                <tr>
                  <th scope="col">Attribute</th>
                  <th scope="col" className="cat-table-count">
                    Punks
                  </th>
                  <th scope="col">Examples</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">
                      <span className="cat-attr-name">
                        {row.thumb ? <LayerImage file={row.thumb} k={2} /> : null}
                        <Link href={row.href}>{row.name}</Link>
                      </span>
                    </th>
                    <td className="cat-table-count num">{formatCount(row.total)}</td>
                    <td>
                      <span className="cat-strip">
                        {row.examples.map((id) => (
                          <SpriteTile key={id} tokenId={id} href={`/punk/${id}`} />
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}
    </div>
  );
}
