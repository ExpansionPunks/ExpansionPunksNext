"use client";

import { useEffect, useState, type ReactNode } from "react";

export type CollectionTab = "map" | "traits" | "verify";

const TABS: readonly { id: CollectionTab; label: string }[] = [
  { id: "map", label: "Map" },
  { id: "traits", label: "Traits & rarity" },
  { id: "verify", label: "Verify onchain" },
];

function tabFromHash(hash: string): CollectionTab {
  const clean = hash.replace(/^#/, "").toLowerCase();
  if (clean === "traits" || clean === "types" || clean === "attributes") return "traits";
  if (clean === "verify" || clean === "how-it-is-made") return "verify";
  return "map";
}

type CollectionTabsProps = {
  map: ReactNode;
  traits: ReactNode;
  verify: ReactNode;
};

/**
 * Compact header + segmented view switch for /collection so the Map workspace
 * fits cleanly in a single desktop viewport without scrolling.
 */
export function CollectionTabs({ map, traits, verify }: CollectionTabsProps) {
  const [tab, setTab] = useState<CollectionTab>("map");

  useEffect(() => {
    const sync = () => setTab(tabFromHash(window.location.hash));
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);

  const choose = (next: CollectionTab) => {
    setTab(next);
    const { pathname, search } = window.location;
    const hash = next === "map" ? "" : `#${next}`;
    window.history.replaceState(window.history.state, "", `${pathname}${search}${hash}`);
  };

  // Delegate clicks on in-page map links (/collection?...#map) inside Traits so
  // the URL query updates synchronously before CollectionExplorer mounts and reads it.
  const onPanelClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const anchor = (event.target as HTMLElement | null)?.closest("a");
    if (!anchor) return;
    const url = new URL(anchor.href, window.location.origin);
    if (url.pathname === "/collection" && (url.hash === "#map" || url.search.length > 0)) {
      event.preventDefault();
      window.history.pushState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      setTab("map");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="wrap cat-tabs-shell" data-tab={tab} onClick={onPanelClick}>
      <header className="cat-tabs-bar">
        <div className="cat-title-inline">
          <h1>Collection</h1>
          <span className="secondary small num">10,000 punks · #10000–#19999</span>
        </div>
        <div className="cat-switch" role="tablist" aria-label="Collection views">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => choose(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <div key={tab} className="cat-tab-panel" data-tab={tab}>
        {tab === "map" ? map : tab === "traits" ? traits : verify}
      </div>
    </div>
  );
}
