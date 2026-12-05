"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plate } from "@/components/ui/Plate";
import {
  CATALOGUE_URL,
  buildCatalogue,
  describeSelection,
  evaluate,
  formatCount,
  hasSelection,
  isTokenId,
  selectionFromParams,
  selectionToParams,
  tokenAttributes,
  tokenSkin,
  tokenType,
  type Catalogue,
  type CatalogueData,
  type DimensionSummary,
  type Selection,
} from "./catalogue";
import { MapCanvas, type FocusRequest, type MapLevel } from "./MapCanvas";

const LEVELS: { level: MapLevel; label: string }[] = [
  { level: "fit", label: "Fit" },
  { level: 1, label: "1x" },
  { level: 2, label: "2x" },
  { level: 3, label: "3x" },
  { level: 4, label: "4x" },
  { level: 8, label: "8x" },
];

export function CollectionExplorer({ dimensions }: { dimensions: DimensionSummary[] }) {
  const router = useRouter();
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [selection, setSelection] = useState<Selection>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [level, setLevel] = useState<MapLevel>("fit");
  const [hover, setHover] = useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(dimensions[0]?.key ?? null);
  const [loadError, setLoadError] = useState(false);
  // Until the URL has been read, writing the selection back would erase its query.
  const [urlRead, setUrlRead] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(CATALOGUE_URL)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<CatalogueData>;
      })
      .then((data) => live && setCatalogue(buildCatalogue(data)))
      .catch(() => live && setLoadError(true));
    return () => {
      live = false;
    };
  }, []);

  // The URL is the shareable state: ?type=male&hair=tiara&punk=12238.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = Number(params.get("punk"));
    // Reading the URL has to wait for hydration; the server render has no query.
    const fromUrl = selectionFromParams(dimensions, params);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelection(fromUrl);
    setUrlRead(true);
    // Open the group the link filtered on, so the reader sees what is ticked.
    const filteredGroup = dimensions.find((d) => fromUrl[d.key]?.length);
    if (filteredGroup) setOpenGroup(filteredGroup.key);
    if (isTokenId(id)) {
      setSelected(id);
      setFocus({ id, nonce: Date.now() });
    }
  }, [dimensions]);

  useEffect(() => {
    if (!urlRead) return;
    const params = selectionToParams(dimensions, selection);
    if (selected !== null) params.set("punk", String(selected));
    const query = params.toString().replace(/%2C/g, ",");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [dimensions, selection, selected, urlRead]);

  const result = useMemo(() => (catalogue ? evaluate(catalogue, selection) : null), [catalogue, selection]);
  const filtered = hasSelection(selection);

  const toggle = useCallback((key: string, value: number) => {
    setSelection((current) => {
      const values = current[key] ?? [];
      const next = values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
      return { ...current, [key]: next };
    });
  }, []);

  const jump = useCallback((id: number) => {
    setSelected(id);
    setFocus({ id, nonce: Date.now() });
  }, []);

  const selectedCount = Object.values(selection).reduce((sum, values) => sum + (values?.length ?? 0), 0);

  return (
    <div className="cat-explorer">
      <div className="cat-filters-toggle">
        <button type="button" className="btn btn-secondary" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
          {filtersOpen ? "Hide filters" : selectedCount ? `Filters (${selectedCount})` : "Filters"}
        </button>
      </div>

      <aside className="cat-filters" data-open={filtersOpen} aria-label="Filters">
        <PunkJump onJump={jump} />
        {dimensions.map((dimension) => {
          const isOpen = openGroup === dimension.key;
          const activeCount = selection[dimension.key]?.length ?? 0;
          return (
            <div key={dimension.key} className="cat-filter-group" data-open={isOpen}>
              <button
                type="button"
                className="cat-filter-trigger"
                aria-expanded={isOpen}
                onClick={() => setOpenGroup((cur) => (cur === dimension.key ? null : dimension.key))}
              >
                <span className="cat-filter-caret" aria-hidden="true">
                  {isOpen ? "▾" : "▸"}
                </span>
                <span>{dimension.label}</span>
                {activeCount > 0 ? <span className="cat-filter-badge num">{activeCount}</span> : null}
              </button>
              {isOpen ? (
                <ul>
                  {dimension.options.map((option) => {
                    const checked = Boolean(selection[dimension.key]?.includes(option.value));
                    const count = result ? result.facets[dimension.key][option.value] : option.total;
                    return (
                      <li key={option.slug} data-empty={!checked && count === 0}>
                        <label>
                          <input type="checkbox" checked={checked} onChange={() => toggle(dimension.key, option.value)} />
                          <span>{option.label}</span>
                          <span className="num">{formatCount(count)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          );
        })}
      </aside>

      <div className="cat-map-column">
        <div className="cat-map-bar">
          <div className="cat-zoom" role="group" aria-label="Zoom">
            {LEVELS.map(({ level: value, label }) => (
              <button key={label} type="button" aria-pressed={level === value} onClick={() => setLevel(value)}>
                {label}
              </button>
            ))}
          </div>
          <p className="cat-map-caption num" aria-live="polite">
            {loadError
              ? "The map data did not load. Reload the page to try again."
              : result
                ? describeSelection(dimensions, selection, result.count)
                : "Loading the map…"}
          </p>
          {filtered ? (
            <button type="button" className="cat-clear-pill" onClick={() => setSelection({})}>
              Clear filters ×
            </button>
          ) : null}
        </div>
        <MapCanvas
          level={level}
          matches={filtered && result ? result.matches : null}
          selected={selected}
          focus={focus}
          onPick={setSelected}
          onHover={setHover}
          onOpen={(id) => router.push(`/punk/${id}`)}
        />
        <p className="cat-map-foot secondary small num">
          {hover !== null && catalogue
            ? `#${hover}, ${tokenType(catalogue.data, hover)}`
            : "Row by row from #10000 at the top left to #19999 at the bottom right."}
        </p>
      </div>

      {selected !== null && catalogue ? (
        <PunkDrawer
          catalogue={catalogue}
          id={selected}
          onStep={jump}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </div>
  );
}

function PunkJump({ onJump }: { onJump: (id: number) => void }) {
  const [value, setValue] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  return (
    <form
      className="cat-jump"
      onSubmit={(event) => {
        event.preventDefault();
        const id = Number(value.trim().replace(/^#/, ""));
        if (!isTokenId(id)) {
          setHint("Punk IDs run from 10000 to 19999.");
          return;
        }
        setHint(null);
        onJump(id);
      }}
    >
      <label htmlFor="cat-jump-id">Go to a punk</label>
      <div>
        <input id="cat-jump-id" inputMode="numeric" autoComplete="off" placeholder="12238" value={value} onChange={(event) => setValue(event.target.value)} />
        <button type="submit" className="btn btn-secondary">
          Go
        </button>
      </div>
      {hint ? <p className="small secondary" role="alert">{hint}</p> : null}
    </form>
  );
}

function PunkDrawer({
  catalogue,
  id,
  onStep,
  onClose,
}: {
  catalogue: Catalogue;
  id: number;
  onStep: (nextId: number) => void;
  onClose: () => void;
}) {
  const prevId = id > 10000 ? id - 1 : 19999;
  const nextId = id < 19999 ? id + 1 : 10000;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft") {
        event.preventDefault();
        onStep(prevId);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onStep(nextId);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previousFocus?.focus?.();
    };
  }, [onClose, onStep, prevId, nextId]);

  const { data } = catalogue;
  const type = tokenType(data, id);
  const skin = tokenSkin(data, id);
  const attributes = tokenAttributes(data, id).map((a) => data.attributes[a].name);

  return (
    <aside className="cat-drawer" aria-label={`ExpansionPunk #${id}`}>
      <button type="button" className="cat-drawer-close" aria-label="Close" onClick={onClose}>
        Close
      </button>
      <div key={id} className="cat-drawer-art">
        <Plate tokenId={id} scale={8} />
      </div>
      <h2 className="num">#{id}</h2>
      <p>{type === skin ? type : `${type}, ${skin.toLowerCase()} skin`}</p>
      <p className="secondary">{attributes.length ? attributes.join(", ") : "No attributes"}</p>
      <Link className="btn btn-primary" href={`/punk/${id}`}>
        View #{id}
      </Link>
      <div className="cat-drawer-step">
        <button type="button" className="btn-text num" onClick={() => onStep(prevId)}>
          ← #{prevId}
        </button>
        <button type="button" className="btn-text num" onClick={() => onStep(nextId)}>
          #{nextId} →
        </button>
      </div>
    </aside>
  );
}
