"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { CopyNote } from "@/app/api/dev-notes/route";

type DraftTarget = {
  element: HTMLElement;
  rect: DOMRect;
  tag: string;
  section: string | null;
  selector: string;
  originalText: string;
};

const ANNOTATABLE_SELECTOR =
  "h1, h2, h3, h4, p, li, dt, dd, figcaption, summary, label, a, button, td, th, strong, span";

function isAnnotatorNode(node: EventTarget | null): boolean {
  return node instanceof Element && Boolean(node.closest("[data-dev-annotator]"));
}

function findTarget(raw: EventTarget | null): HTMLElement | null {
  if (!(raw instanceof HTMLElement)) return null;
  if (isAnnotatorNode(raw)) return null;
  const matched = raw.closest(ANNOTATABLE_SELECTOR);
  if (!(matched instanceof HTMLElement) || isAnnotatorNode(matched)) return null;
  // Prefer meaningful text-bearing blocks over tiny decorative spans.
  const text = matched.innerText?.trim() ?? "";
  if (!text && matched.parentElement) {
    const parent = matched.parentElement.closest(ANNOTATABLE_SELECTOR);
    if (parent instanceof HTMLElement && !isAnnotatorNode(parent)) return parent;
  }
  return text ? matched : null;
}

function nearestSectionId(el: HTMLElement): string | null {
  const withId = el.closest("[id]");
  return withId instanceof HTMLElement && withId.id && withId.id !== "main" ? withId.id : null;
}

function buildSelector(el: HTMLElement): string {
  const parts: string[] = [];
  let cur: HTMLElement | null = el;
  while (cur && cur.tagName.toLowerCase() !== "body" && parts.length < 4) {
    const tag = cur.tagName.toLowerCase();
    if (cur.id) {
      parts.unshift(`${tag}#${cur.id}`);
      break;
    }
    const testId = cur.getAttribute("data-testid");
    if (testId) {
      parts.unshift(`${tag}[data-testid="${testId}"]`);
      break;
    }
    const parent: HTMLElement | null = cur.parentElement;
    if (parent) {
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName);
      const index = sameTag.indexOf(cur);
      parts.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${index + 1})` : tag);
    } else {
      parts.unshift(tag);
    }
    cur = parent;
  }
  return parts.join(" > ");
}

function formatClipboardMarkdown(notes: CopyNote[]): string {
  const byRoute = new Map<string, CopyNote[]>();
  for (const n of notes) {
    const list = byRoute.get(n.route) ?? [];
    list.push(n);
    byRoute.set(n.route, list);
  }
  const out: string[] = [];
  for (const [route, items] of byRoute.entries()) {
    out.push(`## ${route}`);
    items.forEach((item, i) => {
      const sec = item.section ? `(#${item.section}) ` : "";
      out.push(`${i + 1}. ${sec}"${item.originalText.replace(/\s+/g, " ").trim()}" -> ${item.note.trim()}`);
    });
    out.push("");
  }
  return out.join("\n").trim();
}

/**
 * Strictly development-only click-to-annotate overlay for live copy passes.
 * Auto-saves notes to `.context/copy-notes.md` and `.context/copy-notes.json`.
 */
export function DevAnnotator() {
  const pathname = usePathname();
  const [armed, setArmed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notes, setNotes] = useState<CopyNote[]>([]);
  const [hoverRect, setHoverRect] = useState<DOMRect | null>(null);
  const [draft, setDraft] = useState<DraftTarget | null>(null);
  const [draftText, setDraftText] = useState("");
  const [copied, setCopied] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Load persisted notes on mount.
  useEffect(() => {
    let active = true;
    fetch("/api/dev-notes")
      .then((res) => (res.ok ? res.json() : { notes: [] }))
      .then((data: { notes?: CopyNote[] }) => {
        if (active && Array.isArray(data.notes)) setNotes(data.notes);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const persist = useCallback(async (next: CopyNote[]) => {
    setNotes(next);
    setSaveState("saving");
    try {
      const res = await fetch("/api/dev-notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: next }),
      });
      setSaveState(res.ok ? "saved" : "error");
    } catch {
      setSaveState("error");
    }
  }, []);

  // Hotkey Alt+A toggles Annotate mode; Escape closes draft or disarms.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        setDraft(null);
        setHoverRect(null);
        setArmed((a) => !a);
      } else if (event.key === "Escape") {
        if (draft) {
          setDraft(null);
        } else if (armed) {
          setArmed(false);
          setHoverRect(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [armed, draft]);

  // Hover highlight & click capture when armed.
  useEffect(() => {
    if (!armed || draft) return;

    const onMove = (event: MouseEvent) => {
      const target = findTarget(event.target);
      setHoverRect(target ? target.getBoundingClientRect() : null);
    };

    const onClick = (event: MouseEvent) => {
      const target = findTarget(event.target);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      setHoverRect(null);
      setDraft({
        element: target,
        rect: target.getBoundingClientRect(),
        tag: target.tagName.toLowerCase(),
        section: nearestSectionId(target),
        selector: buildSelector(target),
        originalText: (target.innerText ?? "").trim().slice(0, 600),
      });
      setDraftText("");
    };

    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
    };
  }, [armed, draft]);

  useEffect(() => {
    if (draft) {
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [draft]);

  const submitDraft = () => {
    if (!draft) return;
    const cleaned = draftText.trim();
    if (!cleaned) return;
    const nextNote: CopyNote = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      route: pathname || "/",
      hash: window.location.hash || "",
      section: draft.section,
      tag: draft.tag,
      selector: draft.selector,
      originalText: draft.originalText,
      note: cleaned,
      createdAt: new Date().toISOString(),
    };
    setDraft(null);
    void persist([...notes, nextNote]);
  };

  const removeNote = (id: string) => {
    void persist(notes.filter((n) => n.id !== id));
  };

  const clearAll = () => {
    void persist([]);
  };

  const routeNotes = notes.filter((n) => n.route === (pathname || "/"));

  const popoverStyle = (() => {
    if (!draft) return undefined;
    const width = 340;
    const left = Math.max(12, Math.min(draft.rect.left, window.innerWidth - width - 12));
    const preferBelow = draft.rect.bottom + 240 < window.innerHeight;
    const top = preferBelow
      ? Math.max(12, draft.rect.bottom + 8)
      : Math.max(12, draft.rect.top - 230);
    return { left, top, width };
  })();

  return (
    <>
      <style>{`
        .dev-ann-dock {
          position: fixed;
          right: 16px;
          bottom: 16px;
          z-index: 9999;
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px;
          border: 1px solid #141414;
          background: #f6f3ec;
          box-shadow: 0 6px 24px rgba(20, 20, 20, 0.14);
          font-family: var(--font-stack-text), system-ui, sans-serif;
          font-size: 13px;
        }
        .dev-ann-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 32px;
          padding: 0 10px;
          border: 1px solid #d9d4c8;
          background: transparent;
          color: #141414;
          cursor: pointer;
          font: inherit;
          font-weight: 500;
        }
        .dev-ann-btn:hover {
          border-color: #141414;
          background: #ece8df;
        }
        .dev-ann-btn[data-active="true"] {
          border-color: #141414;
          background: #141414;
          color: #f6f3ec;
        }
        .dev-ann-pip {
          width: 8px;
          height: 8px;
          background: #ffbf00;
        }
        .dev-ann-highlight {
          position: fixed;
          z-index: 9997;
          pointer-events: none;
          border: 2px solid #ffbf00;
          background: rgba(255, 191, 0, 0.12);
        }
        .dev-ann-popover {
          position: fixed;
          z-index: 9999;
          display: grid;
          gap: 10px;
          padding: 12px;
          border: 1px solid #141414;
          background: #f6f3ec;
          box-shadow: 0 10px 30px rgba(20, 20, 20, 0.22);
          font-family: var(--font-stack-text), system-ui, sans-serif;
          font-size: 13px;
        }
        .dev-ann-quote {
          padding: 6px 8px;
          border-left: 2px solid #ffbf00;
          background: #ece8df;
          color: #5c574e;
          max-height: 64px;
          overflow: hidden;
          text-overflow: ellipsis;
          line-height: 1.35;
        }
        .dev-ann-kinds {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
        }
        .dev-ann-kind {
          padding: 2px 8px;
          border: 1px solid #d9d4c8;
          background: transparent;
          color: #5c574e;
          cursor: pointer;
          font: inherit;
          font-size: 12px;
        }
        .dev-ann-kind[data-active="true"] {
          border-color: #141414;
          background: #141414;
          color: #f6f3ec;
        }
        .dev-ann-textarea {
          width: 100%;
          min-height: 76px;
          padding: 8px;
          border: 1px solid #141414;
          background: #fff;
          color: #141414;
          font: inherit;
          resize: vertical;
        }
        .dev-ann-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .dev-ann-drawer {
          position: fixed;
          right: 16px;
          bottom: 62px;
          z-index: 9998;
          display: grid;
          gap: 10px;
          width: min(380px, calc(100vw - 32px));
          max-height: min(65vh, 520px);
          overflow-y: auto;
          padding: 14px;
          border: 1px solid #141414;
          background: #f6f3ec;
          box-shadow: 0 10px 30px rgba(20, 20, 20, 0.2);
          font-family: var(--font-stack-text), system-ui, sans-serif;
          font-size: 13px;
        }
        .dev-ann-item {
          display: grid;
          gap: 4px;
          padding-top: 10px;
          border-top: 1px solid #d9d4c8;
        }
        .dev-ann-meta {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          color: #5c574e;
          font-size: 12px;
        }
        .dev-ann-tag {
          padding: 1px 5px;
          background: #ffbf00;
          color: #141414;
          font-weight: 600;
          font-size: 11px;
          text-transform: uppercase;
        }
      `}</style>

      {hoverRect && armed && !draft ? (
        <div
          className="dev-ann-highlight"
          data-dev-annotator="true"
          style={{
            left: hoverRect.left - 2,
            top: hoverRect.top - 2,
            width: hoverRect.width + 4,
            height: hoverRect.height + 4,
          }}
        />
      ) : null}

      {draft && popoverStyle ? (
        <div className="dev-ann-popover" data-dev-annotator="true" style={popoverStyle}>
          <div className="dev-ann-meta">
            <span>
              <code>{pathname}</code>
              {draft.section ? ` #${draft.section}` : ""} · &lt;{draft.tag}&gt;
            </span>
            <button type="button" className="dev-ann-kind" onClick={() => setDraft(null)}>
              Esc
            </button>
          </div>
          <div className="dev-ann-quote">&ldquo;{draft.originalText.slice(0, 160)}&rdquo;</div>
          <textarea
            ref={textareaRef}
            className="dev-ann-textarea"
            placeholder="Add a note… (Ctrl+Enter to save)"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                submitDraft();
              }
            }}
          />
          <div className="dev-ann-row">
            <span style={{ color: "#5c574e", fontSize: 12 }}>Saves to .context/copy-notes.md</span>
            <button type="button" className="dev-ann-btn" data-active="true" onClick={submitDraft}>
              Save note
            </button>
          </div>
        </div>
      ) : null}

      {drawerOpen ? (
        <aside className="dev-ann-drawer" data-dev-annotator="true" aria-label="Copy annotations">
          <div className="dev-ann-row">
            <strong>
              Copy notes ({notes.length})
              {routeNotes.length > 0 ? ` · ${routeNotes.length} on this page` : ""}
            </strong>
            <div style={{ display: "flex", gap: 6 }}>
              {notes.length > 0 ? (
                <button
                  type="button"
                  className="dev-ann-kind"
                  onClick={() => {
                    void navigator.clipboard?.writeText(formatClipboardMarkdown(notes)).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    });
                  }}
                >
                  {copied ? "Copied ✓" : "Copy MD"}
                </button>
              ) : null}
              {notes.length > 0 ? (
                <button type="button" className="dev-ann-kind" onClick={clearAll}>
                  Clear all
                </button>
              ) : null}
            </div>
          </div>

          {notes.length === 0 ? (
            <p style={{ color: "#5c574e" }}>
              Click <strong>Annotate</strong> (or press <code>Alt+A</code>), then click any text on any page to leave a
              note. Everything auto-saves to <code>.context/copy-notes.md</code>.
            </p>
          ) : (
            notes.map((item) => (
              <div key={item.id} className="dev-ann-item">
                <div className="dev-ann-meta">
                  <span>
                    <code>
                      {item.route}
                      {item.section ? `#${item.section}` : ""}
                    </code>
                  </span>
                  <button type="button" className="dev-ann-kind" onClick={() => removeNote(item.id)}>
                    Delete
                  </button>
                </div>
                <div className="dev-ann-quote">&ldquo;{item.originalText.slice(0, 120)}&rdquo;</div>
                <div>{item.note}</div>
              </div>
            ))
          )}
        </aside>
      ) : null}

      <div className="dev-ann-dock" data-dev-annotator="true">
        <button
          type="button"
          className="dev-ann-btn"
          data-active={armed}
          title="Click any text on the page to annotate (Alt+A)"
          onClick={() => {
            setDraft(null);
            setHoverRect(null);
            setArmed((a) => !a);
          }}
        >
          {armed ? <span className="dev-ann-pip" aria-hidden="true" /> : null}
          {armed ? "Annotating (Esc)" : "Annotate"}
        </button>
        <button
          type="button"
          className="dev-ann-btn"
          data-active={drawerOpen}
          onClick={() => setDrawerOpen((o) => !o)}
        >
          Notes ({notes.length})
        </button>
        {saveState === "saved" ? (
          <span style={{ color: "#5c574e", paddingInline: 4 }} title="Saved to .context/copy-notes.md">
            Saved
          </span>
        ) : saveState === "error" ? (
          <span style={{ color: "#a4161a", paddingInline: 4 }}>Save err</span>
        ) : null}
      </div>
    </>
  );
}
