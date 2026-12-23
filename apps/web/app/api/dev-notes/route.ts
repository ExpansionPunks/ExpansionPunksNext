import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export type CopyNote = {
  id: string;
  route: string;
  hash: string;
  section: string | null;
  tag: string;
  selector: string;
  originalText: string;
  note: string;
  kind?: "rewrite" | "cut" | "clarify" | "move" | "note";
  createdAt: string;
};

function notesDir() {
  // apps/web -> repo root/.context
  return path.resolve(process.cwd(), "..", "..", ".context");
}

function jsonPath() {
  return path.join(notesDir(), "copy-notes.json");
}

function markdownPath() {
  return path.join(notesDir(), "copy-notes.md");
}

function formatMarkdown(notes: CopyNote[]): string {
  const lines: string[] = [
    "# Copy Annotations",
    "",
    `_Last updated: ${new Date().toISOString()} · ${notes.length} note${notes.length === 1 ? "" : "s"}_`,
    "",
  ];

  const byRoute = new Map<string, CopyNote[]>();
  for (const item of notes) {
    const key = item.route || "/";
    const list = byRoute.get(key) ?? [];
    list.push(item);
    byRoute.set(key, list);
  }

  for (const [route, items] of byRoute.entries()) {
    lines.push(`## \`${route}\``, "");
    items.forEach((item, idx) => {
      const location = [item.section ? `#${item.section}` : null, `<${item.tag}>`].filter(Boolean).join(" · ");
      const badge = item.kind && item.kind !== "note" ? `[${item.kind.toUpperCase()}] ` : "";
      lines.push(`### ${idx + 1}. ${badge}${location || item.selector}`);
      lines.push(`- **Original:** ${item.originalText.replace(/\s+/g, " ").trim()}`);
      lines.push(`- **Note:** ${item.note.trim()}`);
      lines.push(`- **Selector:** \`${item.selector}\``);
      lines.push("");
    });
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function unavailable() {
  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

export async function GET() {
  if (process.env.NODE_ENV !== "development") return unavailable();
  try {
    const raw = await readFile(jsonPath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return NextResponse.json({ notes: Array.isArray(parsed) ? parsed : [] });
  } catch {
    return NextResponse.json({ notes: [] });
  }
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") return unavailable();
  try {
    const body = (await request.json()) as { notes?: unknown };
    if (!Array.isArray(body.notes)) {
      return NextResponse.json({ error: "Invalid notes payload." }, { status: 400 });
    }
    const notes = body.notes as CopyNote[];
    await mkdir(notesDir(), { recursive: true });
    await writeFile(jsonPath(), `${JSON.stringify(notes, null, 2)}\n`, "utf8");
    await writeFile(markdownPath(), formatMarkdown(notes), "utf8");
    return NextResponse.json({ ok: true, count: notes.length });
  } catch (error) {
    console.error("Failed to save copy notes", error);
    return NextResponse.json({ error: "Could not save copy notes." }, { status: 500 });
  }
}
