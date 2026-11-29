// Per-part editor markers (N4): one file per part, timed on that part's kept take.
//   - DaVinci Resolve: a marker EDL (Media Pool → right-click the timeline → Timelines → Import →
//     Timeline Markers from EDL). Marker lines follow Resolve's own marker-EDL export:
//       001  001      V     C        01:00:05:00 01:00:05:01 01:00:05:00 01:00:05:01
//        |C:ResolveColorGreen |M:SAID: code GLOW15 |D:30
//   - Adobe Premiere Pro: an FCP7 XML (xmeml v4) sequence with sequence markers (File → Import).
// Both are plain strings built from the take's coverage, so they are unit-tested with golden strings.
// No status is upgraded here: a ? line stays CHECK, and a line with no time gets no marker (never a false ✓).
import type { MustSayItem, Project, Take } from "./types";
import { combinedCoverage, pickupsOf } from "./report";

export type MarkerColor = "blue" | "green" | "yellow" | "red" | "purple";

export type Marker = {
  atMs: number;
  /** 0 = a point marker. */
  durMs: number;
  name: string;
  note: string;
  color: MarkerColor;
};

export type ExportOpts = {
  /** Frames per second of the footage. Phone video is ~30 fps. */
  fps?: number;
  /** Record timecode of frame 0 in the Resolve EDL. Resolve timelines start at 01:00:00:00 by default. */
  edlStartTc?: string;
};

export const DEFAULT_FPS = 30;
export const DEFAULT_EDL_START = "01:00:00:00";

/** Exact lines (codes, prices) keep their full text so the digits are in the marker; points use the short cue. */
const label = (i: MustSayItem) => (i.matchMode === "exact" ? i.textRequired : i.short?.trim() || i.textRequired);

/**
 * Markers for one part take, in time order. Uses the take plus its pickups (combinedCoverage), but only lines
 * heard in the take itself have a time; lines covered only in a pickup, and lines never heard, are listed in the
 * part marker's note instead.
 */
export function partMarkers(project: Project, take: Take): Marker[] {
  const partId = take.partId;
  const part = project.beats.find((b) => b.id === partId);
  const partNo = project.beats.findIndex((b) => b.id === partId) + 1;
  const comb = combinedCoverage(project, take);
  const items = project.items.filter((i) => !i.nonSpoken && (i.matchMode === "forbidden" || i.segmentId === partId));
  const timed: Marker[] = [];
  const inPickup: string[] = [];
  const missing: string[] = [];
  for (const i of items) {
    const c = comb[i.id];
    if (!c) continue;
    if (i.matchMode === "forbidden") {
      if (c.status === "forbidden" && !c.fromPickup && c.startMs !== undefined) {
        timed.push({ atMs: c.startMs, durMs: Math.max(0, (c.endMs ?? c.startMs) - c.startMs), name: `CUT: ${label(i)}`, note: quoteNote(c.evidenceQuote, "A ruled-out line was spoken. Cut it."), color: "red" });
      }
      continue;
    }
    if (c.status === "missing") {
      if (i.required) missing.push(label(i));
      continue;
    }
    if (c.fromPickup || c.startMs === undefined) {
      inPickup.push(`${c.status === "said" ? "" : "check "}${label(i)}`);
      continue;
    }
    const said = c.status === "said";
    timed.push({
      atMs: c.startMs,
      durMs: Math.max(0, (c.endMs ?? c.startMs) - c.startMs),
      name: `${said ? "SAID" : "CHECK"}: ${label(i)}`,
      note: said ? quoteNote(c.evidenceQuote) : quoteNote(c.heard ?? c.evidenceQuote, c.reason ?? "Not sure this was said. Listen before you cut."),
      color: said ? "green" : "yellow",
    });
  }
  if (take.brandSpan) {
    timed.push({ atMs: take.brandSpan.startMs, durMs: Math.max(0, take.brandSpan.endMs - take.brandSpan.startMs), name: "BRAND SECTION", note: "Keep the disclosure label on screen for this whole span (videos 2+ min).", color: "purple" });
  }
  const ps = pickupsOf(project, take.id);
  const notes = [
    `take ${take.idx}${take.keep ? " (kept)" : ""}`,
    missing.length ? `missing: ${missing.join("; ")}` : "",
    inPickup.length ? `in pickup clip: ${inPickup.join("; ")}` : "",
    ps.length ? `${ps.length} pickup clip${ps.length > 1 ? "s" : ""} recorded separately` : "",
  ].filter(Boolean);
  const head: Marker = { atMs: 0, durMs: 0, name: `PART ${partNo}: ${part?.title ?? "Part"}`, note: notes.join(" · "), color: "blue" };
  timed.sort((a, b) => a.atMs - b.atMs || a.name.localeCompare(b.name));
  return [head, ...timed];
}

function quoteNote(q?: string, extra?: string) {
  return [q ? `"${q}"` : "", extra ?? ""].filter(Boolean).join(" · ");
}

// ---- timecode ----

export const msToFrames = (ms: number, fps = DEFAULT_FPS) => Math.max(0, Math.round((ms * fps) / 1000));

/** Non-drop-frame timecode HH:MM:SS:FF for a frame count. */
export function framesToTc(frames: number, fps = DEFAULT_FPS) {
  const f = Math.max(0, Math.round(frames));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(f / (fps * 3600)))}:${p(Math.floor(f / (fps * 60)) % 60)}:${p(Math.floor(f / fps) % 60)}:${p(f % fps)}`;
}

export function tcToFrames(tc: string, fps = DEFAULT_FPS) {
  const m = /^(\d{2}):(\d{2}):(\d{2})[:;](\d{2})$/.exec(tc.trim());
  if (!m) throw new Error(`bad timecode ${tc}`);
  const [h, mi, s, f] = m.slice(1).map(Number);
  return ((h * 60 + mi) * 60 + s) * fps + f;
}

// ---- DaVinci Resolve marker EDL ----

const RESOLVE_COLOR: Record<MarkerColor, string> = {
  blue: "ResolveColorBlue",
  green: "ResolveColorGreen",
  yellow: "ResolveColorYellow",
  red: "ResolveColorRed",
  purple: "ResolveColorPurple",
};

/** EDL text has no escaping: keep marker text on one line, without the "|" field separator. */
const edlText = (s: string) => s.replace(/[\r\n|]+/g, " ").replace(/\s+/g, " ").trim();

export function resolveEdl(title: string, markers: Marker[], opts: ExportOpts = {}): string {
  const fps = opts.fps ?? DEFAULT_FPS;
  const base = tcToFrames(opts.edlStartTc ?? DEFAULT_EDL_START, fps);
  const lines = [`TITLE: ${edlText(title)}`, "FCM: NON-DROP FRAME", ""];
  markers.forEach((m, k) => {
    const at = base + msToFrames(m.atMs, fps);
    const dur = Math.max(1, msToFrames(m.durMs, fps));
    const a = framesToTc(at, fps);
    const b = framesToTc(at + 1, fps);
    const name = edlText(m.note ? `${m.name} — ${m.note}` : m.name);
    lines.push(`${String(k + 1).padStart(3, "0")}  001      V     C        ${a} ${b} ${a} ${b}  `);
    lines.push(` |C:${RESOLVE_COLOR[m.color]} |M:${name} |D:${dur}`);
    lines.push("");
  });
  return lines.join("\r\n");
}

// ---- Premiere Pro: FCP7 XML (xmeml) sequence markers ----

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function premiereXml(title: string, markers: Marker[], durationMs: number, opts: ExportOpts = {}): string {
  const fps = opts.fps ?? DEFAULT_FPS;
  const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
  const dur = Math.max(1, msToFrames(durationMs, fps), ...markers.map((m) => msToFrames(m.atMs + m.durMs, fps) + 1));
  const out: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE xmeml>`,
    `<xmeml version="4">`,
    `  <sequence id="oncue-markers">`,
    `    <name>${xml(title)}</name>`,
    `    <duration>${dur}</duration>`,
    `    ${rate}`,
    `    <timecode>${rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>`,
  ];
  for (const m of markers) {
    const inF = msToFrames(m.atMs, fps);
    const outF = m.durMs > 0 ? inF + Math.max(1, msToFrames(m.durMs, fps)) : -1;
    out.push(`    <marker><name>${xml(m.name)}</name><comment>${xml(m.note)}</comment><in>${inF}</in><out>${outF}</out></marker>`);
  }
  out.push(`    <media><video><track/></video><audio><track/></audio></media>`, `  </sequence>`, `</xmeml>`, ``);
  return out.join("\n");
}

// ---- one file per part ----

export type PartFile = { name: string; content: string; type: string };

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "part";

/** The Resolve EDL and the Premiere XML for one part take. File names say the part and the take. */
export function partEditorFiles(project: Project, take: Take, opts: ExportOpts = {}): PartFile[] {
  const partNo = project.beats.findIndex((b) => b.id === take.partId) + 1;
  const part = project.beats.find((b) => b.id === take.partId);
  const title = `${project.title} - part ${partNo} ${part?.title ?? ""} - take ${take.idx}`.replace(/\s+/g, " ").trim();
  const base = `${String(partNo).padStart(2, "0")}-${slug(part?.title ?? "part")}-take${take.idx}`;
  const markers = partMarkers(project, take);
  return [
    { name: `${base}-resolve-markers.edl`, content: resolveEdl(title, markers, opts), type: "text/plain;charset=utf-8" },
    { name: `${base}-premiere-markers.xml`, content: premiereXml(title, markers, take.durationMs ?? 0, opts), type: "application/xml;charset=utf-8" },
  ];
}
