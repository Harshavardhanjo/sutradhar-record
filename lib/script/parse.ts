// Creator's own script → segments + pointers, deterministically (no LLM needed).
// Headings: "## Hook", "[Story]", "HOOK:", "Brand:", ALL CAPS lines, "Segment 2". Bullets
// under a heading become pointers. Without headings, blank-line paragraphs become segments.
import type { Beat, MustSayItem } from "../types";

const SEG_WORDS =
  /^(hook|intro|introduction|opening|story|main|middle|body|brand|brand segment|sponsor|sponsored|sponsorship|integration|ad|promo|cta|call to action|outro|ending|end|closing|conclusion|recap|tips?|review|segment\s*\d+|part\s*\d+|scene\s*\d+|section\s*\d+)$/i;
const BRAND = /brand|sponsor|integration|\bad\b|promo|partner/i;
const BULLET = /^\s*(?:[-*•→–▪]|\d+[.)])\s+(.+)$/;

type Heading = { title: string; inline?: string };

function asHeading(line: string): Heading | null {
  const t = line.trim();
  if (!t || t.length > 70) return null;
  let m = t.match(/^#{1,6}\s+(.+?)\s*:?$/);
  if (m) return { title: m[1] };
  m = t.match(/^\[(.+?)\]\s*(.*)$/);
  if (m) return { title: m[1], inline: m[2] || undefined };
  m = t.match(/^(?:\d+[.)]\s*)?(.{2,40}?):\s*(.*)$/);
  if (m && (SEG_WORDS.test(m[1].trim()) || (!m[2] && m[1].split(/\s+/).length <= 4)))
    return { title: m[1].trim(), inline: m[2] || undefined };
  if (/^[A-Z0-9 &/'-]{3,40}$/.test(t) && /[A-Z]{3}/.test(t)) return { title: t };
  if (SEG_WORDS.test(t)) return { title: t };
  return null;
}

const ACRONYMS = new Set(["I", "CTA", "FAQ", "Q&A", "QA", "AMA", "POV", "DIY", "AI", "UK", "US", "USA", "PS"]);
const titleCase = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  // an all-caps heading ("WHY NOW", "THE MESSAGE") → sentence case, keeping acronyms ("CTA")
  if (t === t.toUpperCase() && /[A-Z]{2}/.test(t) && !ACRONYMS.has(t))
    return t
      .split(" ")
      .map((w, i) => (ACRONYMS.has(w) ? w : i === 0 ? w.charAt(0) + w.slice(1).toLowerCase() : w.toLowerCase()))
      .join(" ");
  return t.replace(/\b([A-Z])([A-Z]{3,})\b/g, (_, a: string, b: string) => a + b.toLowerCase()).replace(/^(.)/, (c) => c.toUpperCase());
};

function firstWords(s: string, n = 9) {
  const w = s.replace(/\s+/g, " ").trim().split(" ");
  return w.slice(0, n).join(" ") + (w.length > n ? "…" : "");
}

export type ParsedScript = { segments: Beat[]; pointers: MustSayItem[]; structured: boolean };

/** Exact items hiding inside a pointer: promo codes (LETTERS+digits) and URLs. */
export function exactItemsIn(text: string, segmentId: string, idBase: string): MustSayItem[] {
  const out: MustSayItem[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/\b[A-Z][A-Z]{1,}[0-9]{1,4}[A-Z0-9]*\b/g)) {
    if (seen.has(m[0])) continue;
    seen.add(m[0]);
    out.push({
      id: `${idBase}-c${out.length}`,
      kind: "promo_code",
      textRequired: m[0],
      matchMode: "exact",
      spokenForms: [],
      aliases: [],
      required: true,
      sourceQuote: m[0],
      segmentId,
    });
  }
  for (const m of text.matchAll(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[a-z0-9._~/-]*)?/gi)) {
    if (!/[a-z]/i.test(m[0]) || seen.has(m[0]) || /^\d/.test(m[0])) continue;
    seen.add(m[0]);
    const url = m[0].replace(/[.,]$/, "");
    out.push({
      id: `${idBase}-u${out.length}`,
      kind: "url",
      textRequired: url,
      matchMode: "exact",
      spokenForms: [url.replace(/\./g, " dot ").replace(/\//g, " slash ")],
      aliases: [],
      required: true,
      sourceQuote: url,
      segmentId,
    });
  }
  return out;
}

export function parseScript(raw: string): ParsedScript {
  const lines = raw.replace(/\r/g, "").split("\n");
  type Seg = { title: string; body: string[]; bullets: string[] };
  const segs: Seg[] = [];
  let cur: Seg | null = null;
  let headings = 0;
  for (const line of lines) {
    const h = asHeading(line);
    if (h) {
      headings++;
      cur = { title: titleCase(h.title), body: h.inline ? [h.inline] : [], bullets: [] };
      segs.push(cur);
      continue;
    }
    if (!line.trim()) {
      if (cur) cur.body.push("");
      continue;
    }
    if (!cur) {
      cur = { title: "Intro", body: [], bullets: [] };
      segs.push(cur);
    }
    const b = line.match(BULLET);
    if (b) cur.bullets.push(b[1].trim());
    cur.body.push(line.trim());
  }

  let structured = headings >= 1;
  let final: Seg[] = segs.filter((s) => s.body.some((l) => l.trim()) || s.bullets.length);
  if (!structured) {
    // No headings: paragraphs become segments.
    const paras = raw
      .replace(/\r/g, "")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    let chunks = paras;
    if (paras.length < 2) {
      const sentences = raw.replace(/\s+/g, " ").match(/[^.!?।]+[.!?।]+|\S[^.!?।]*$/g) ?? [raw];
      const per = Math.max(1, Math.ceil(sentences.length / 4));
      chunks = [];
      for (let i = 0; i < sentences.length; i += per) chunks.push(sentences.slice(i, i + per).join(" ").trim());
    }
    final = chunks.map((c, i) => ({
      title: `Part ${i + 1}`,
      body: c.split("\n"),
      bullets: c.split("\n").map((l) => l.match(BULLET)?.[1]).filter((x): x is string => !!x),
    }));
    structured = false;
  }

  const segments: Beat[] = [];
  const pointers: MustSayItem[] = [];
  // the first brand-looking segment is THE brand segment (only one)
  const brandIdx = final.findIndex((s) => BRAND.test(s.title));
  final.forEach((s, i) => {
    const id = `s${i + 1}`;
    const text = s.body.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    segments.push({
      id,
      title: s.title,
      cue: s.bullets[0] ? firstWords(s.bullets[0], 8) : firstWords(text.replace(BULLET, "$1"), 8),
      text,
      isIntegration: BRAND.test(s.title) || undefined,
    });
    const isBrand = i === brandIdx;
    s.bullets.forEach((b, k) => {
      // A bullet under BRAND is a line the sponsor pays for, even when the creator typed it: strict brand
      // item (judged strictly, never ticked locally by word overlap), not a lenient own point.
      pointers.push({
        id: `${id}-p${k + 1}`,
        kind: "talking_point",
        textRequired: b,
        matchMode: "semantic",
        spokenForms: [],
        aliases: [],
        required: true,
        sourceQuote: b,
        segmentId: id,
        fromScript: !isBrand,
        short: firstWords(b, 4).replace(/…$/, ""),
      });
    });
    pointers.push(...exactItemsIn(text, id, id));
  });
  // only one brand segment
  let seenBrand = false;
  for (const s of segments) {
    if (s.isIntegration && seenBrand) s.isIntegration = undefined;
    if (s.isIntegration) seenBrand = true;
  }
  return { segments, pointers, structured };
}
