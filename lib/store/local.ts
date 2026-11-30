"use client";
// Local-first storage: project JSON in localStorage, media blobs in IndexedDB.
// Supabase sync is best-effort (POST /api/projects) so the app works offline-ish and
// without a database. The sync sends the brief, script, items and every take's transcript and
// coverage (not media), unless the creator switched the project to "this device only". Video never leaves the device; audio snippets only on "Share proof".

import { useCallback, useEffect, useState } from "react";
import { DEMO_BEATS, DEMO_BRIEF, DEMO_CONFUSIONS, DEMO_ITEMS, DEMO_PREP, DEMO_SCRIPT } from "../demo";
import { CHAI_BRIEF, CHAI_ITEMS, CHAI_PREP, CHAI_SCRIPT } from "../chai";
import { MONEY_BRIEF, MONEY_ITEMS, MONEY_PREP, MONEY_PRESHOT, MONEY_SCRIPT, MONEY_TITLE, type PreShotTake } from "../money";
import { PITCH_BRIEF, PITCH_ITEMS, PITCH_PREP, PITCH_SCRIPT, PITCH_TITLE } from "../pitch";
import type { Coverage, Project, Take, TranscriptSegment } from "../types";
import { parseScript } from "../script/parse";

const INDEX = "sr:projects";
const key = (id: string) => `sr:project:${id}`;

export function uuid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // fallback (older browsers)
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16),
  );
}

function readJson<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch (e) {
    // One corrupted entry must not take the whole "On this device" list down (L13).
    console.warn(`Skipping unreadable ${k}`, e);
    return fallback;
  }
}

export function listProjects(): Project[] {
  if (typeof window === "undefined") return [];
  const ids = readJson<unknown>(INDEX, []);
  if (!Array.isArray(ids)) return [];
  return ids
    .filter((x): x is string => typeof x === "string")
    .map(getProject)
    .filter((p): p is Project => !!p && typeof p === "object" && Array.isArray(p.takes) && Array.isArray(p.items));
}

/**
 * Projects whose last local save failed (storage full), kept in memory so the next update and sync start
 * from what the creator actually has, not the older copy in localStorage. Each sync is the full truth and
 * the server purges takes missing from it, so a stale snapshot would delete a take the server already has,
 * with its shared proof page (review F5). Cleared when a save works again.
 */
const unsaved = new Map<string, Project>();

export function getProject(id: string): Project | null {
  if (typeof window === "undefined") return null;
  return unsaved.get(id) ?? readJson<Project | null>(key(id), null);
}

const listeners = new Set<(p: Project) => void>();

// ---- save failures (L13): the UI shows them instead of pretending the data is safe ----
let lastSaveError: string | null = null;
const errorListeners = new Set<(msg: string | null) => void>();
function setSaveError(msg: string | null) {
  if (msg === lastSaveError) return;
  lastSaveError = msg;
  for (const l of errorListeners) l(msg);
}

/** The last local save failure ("this browser's storage is full"), or null once a save works again. */
export function useSaveError() {
  const [msg, setMsg] = useState<string | null>(lastSaveError);
  useEffect(() => {
    errorListeners.add(setMsg);
    return () => {
      errorListeners.delete(setMsg);
    };
  }, []);
  return msg;
}

// ---- per-browser write key (M5): proves to the server that this browser created the project ----
const WRITE_KEY = "sr:writekey";
let memKey: string | null = null;

/** Header for every write to /api/projects, /api/takes and /api/share. */
export function writeHeaders(): Record<string, string> {
  let k = memKey;
  try {
    k = k ?? localStorage.getItem(WRITE_KEY);
  } catch {}
  if (!k || !/^[0-9a-f]{32,128}$/.test(k)) {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    k = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    try {
      localStorage.setItem(WRITE_KEY, k);
    } catch {}
  }
  memKey = k;
  return { "x-oncue-write-key": k };
}

// ---- "Keep this project on this device only" (H2): a per-project flag the sync honours ----
const localOnlyKey = (id: string) => `sr:localonly:${id}`;
const localOnlyListeners = new Set<() => void>();

export function isLocalOnly(id: string): boolean {
  try {
    return localStorage.getItem(localOnlyKey(id)) === "1";
  } catch {
    return false;
  }
}

/**
 * Turn "this device only" on or off. On: cancels any queued sync and deletes the synced copy on the
 * server (proof pages already shared stay live). Off: syncs the project now.
 * Resolves to false if the server copy couldn't be deleted (the flag is still set; nothing new is sent).
 */
export async function setLocalOnly(id: string, on: boolean): Promise<boolean> {
  try {
    if (on) localStorage.setItem(localOnlyKey(id), "1");
    else localStorage.removeItem(localOnlyKey(id));
  } catch {}
  for (const l of localOnlyListeners) l();
  if (!on) {
    const p = getProject(id);
    if (p) scheduleSync(p);
    return true;
  }
  if (syncPending?.id === id) syncPending = null;
  try {
    if (syncInFlight) await syncDone?.catch(() => {}); // let a running sync land first, then delete
    const res = await fetch(`/api/projects?id=${encodeURIComponent(id)}`, { method: "DELETE", headers: writeHeaders() });
    return res.ok;
  } catch {
    return false;
  }
}

export function useLocalOnly(id: string | undefined) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!id) return;
    const l = () => setOn(isLocalOnly(id));
    l();
    localOnlyListeners.add(l);
    return () => {
      localOnlyListeners.delete(l);
    };
  }, [id]);
  return on;
}

// ---- server sync: debounced, one request at a time, always the newest snapshot (L3) ----
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncPending: Project | null = null;
let syncInFlight = false;
let syncDone: Promise<unknown> | null = null;

function scheduleSync(p: Project) {
  if (isLocalOnly(p.id)) return;
  syncPending = p;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(flushSync, 1500);
}

async function flushSync() {
  syncTimer = null;
  if (syncInFlight || !syncPending) return; // the running request picks it up when it finishes
  const p = syncPending;
  syncPending = null;
  if (isLocalOnly(p.id)) return;
  syncInFlight = true;
  try {
    syncDone = fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json", ...writeHeaders() }, body: JSON.stringify(p) });
    await syncDone;
  } catch {
    // best effort: the next save sends the whole snapshot again
  } finally {
    syncInFlight = false;
    if (syncPending && !syncTimer) void flushSync();
  }
}

/** Returns false when the project could not be written to this browser's storage. */
export function saveProject(p: Project, opts: { sync?: boolean } = {}): boolean {
  let saved = true;
  try {
    localStorage.setItem(key(p.id), JSON.stringify(p));
    const ids = readJson<string[]>(INDEX, []);
    if (!ids.includes(p.id)) localStorage.setItem(INDEX, JSON.stringify([p.id, ...ids].slice(0, 50)));
    unsaved.delete(p.id);
    setSaveError(null);
  } catch (e) {
    saved = false;
    unsaved.set(p.id, p);
    console.warn("localStorage full?", e);
    setSaveError("Couldn't save on this device: the browser's storage is full or blocked. Changes will be lost when you reload.");
  }
  for (const l of listeners) l(p);
  if (opts.sync !== false) scheduleSync(p);
  return saved;
}

/**
 * Delete one take (and its pickups) from the server: the take rows, its proof pages and their audio
 * snippets (H1). Cancels a queued sync first, so an older snapshot can't put the take back.
 * Resolves to true when the server copy is gone or there is no database; false on a network/server error.
 * A later sync without the take also removes it, so a failure here is retried on the next save.
 */
export async function deleteTakeOnServer(projectId: string, takeId: string): Promise<boolean> {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  syncPending = null;
  try {
    const res = await fetch(`/api/takes/${encodeURIComponent(takeId)}?project=${encodeURIComponent(projectId)}`, { method: "DELETE", headers: writeHeaders() });
    return res.ok;
  } catch {
    return false;
  }
}

export function newProject(partial: Partial<Project> = {}): Project {
  return {
    id: uuid(),
    title: "New brand video",
    createdAt: new Date().toISOString(),
    items: [],
    beats: [],
    takes: [],
    confusions: [],
    ...partial,
  };
}

export function newDemoProject(): Project {
  return newProject({
    title: "NimbuFresh integration (demo)",
    brief: { rawText: DEMO_BRIEF, source: "paste" },
    items: DEMO_ITEMS.map((i) => ({ ...i })),
    beats: DEMO_BEATS.map((b) => ({ ...b })),
    confusions: DEMO_CONFUSIONS.map((c) => ({ ...c })),
    isDemo: true,
  });
}

/** Demo in script mode: the creator's own script + the brand's must-says in the brand segment. */
export function newDemoScriptProject(): Project {
  const parsed = parseScript(DEMO_SCRIPT);
  const brandSeg = parsed.segments.find((s) => s.isIntegration) ?? parsed.segments[0];
  return newProject({
    title: "Summer cricket vlog × NimbuFresh (demo)",
    mode: "script",
    script: { rawText: DEMO_SCRIPT, source: "paste" },
    brief: { rawText: DEMO_BRIEF, source: "paste" },
    beats: parsed.segments.map((b) => ({ ...b, ...DEMO_PREP.parts[b.id] })),
    items: [
      ...parsed.pointers.map((i) => (DEMO_PREP.cues[i.id] ? { ...i, short: DEMO_PREP.cues[i.id] } : i)),
      ...DEMO_ITEMS.map((i) => ({ ...i, segmentId: i.nonSpoken || i.matchMode === "forbidden" ? undefined : brandSeg.id })),
    ],
    confusions: DEMO_CONFUSIONS.map((c) => ({ ...c })),
    isDemo: true,
    confirmed: true,
  });
}

/** The demo everyone shoots: the chai machine review, sponsored by ChaiGPT (made up). Prepared cues, no AI wait. */
export function newChaiProject(): Project {
  const parsed = parseScript(CHAI_SCRIPT);
  const brandSeg = parsed.segments.find((s) => s.isIntegration) ?? parsed.segments[0];
  return newProject({
    title: "The office chai machine: a review × ChaiGPT",
    mode: "script",
    script: { rawText: CHAI_SCRIPT, source: "paste" },
    brief: { rawText: CHAI_BRIEF, source: "paste" },
    beats: parsed.segments.map((b) => ({ ...b, ...CHAI_PREP.parts[b.id] })),
    items: [
      ...parsed.pointers.map((i) => (CHAI_PREP.cues[i.id] ? { ...i, short: CHAI_PREP.cues[i.id] } : i)),
      ...CHAI_ITEMS.map((i) => ({ ...i, segmentId: i.nonSpoken || i.matchMode === "forbidden" ? undefined : brandSeg.id })),
    ],
    isDemo: true,
    confirmed: true,
  });
}

/**
 * A pre-shot take for the /try demo: the creator's words as transcript segments (estimated timings), and each
 * covered point with its exact quote. Marked `preShot` (no recording on this device), already final-checked.
 */
function preShotTake(projectId: string, partId: string, idx: number, t: PreShotTake, startedAt: Date, targetSec = 60): Take {
  // The lines are an excerpt of a long-form part: spread them across a take as long as the part's target (a
  // first take that forgot a point runs a little short), so durations look like the real video.
  const at = Math.round((targetSec + (t.keep ? 4 : -9)) * 1000);
  const slot = at / t.lines.length;
  const segments: TranscriptSegment[] = t.lines.map((text, k) => {
    const start = Math.round(k * slot + 800);
    return { id: `pre-${partId}-${idx}-${k}`, text, startMs: start, endMs: Math.min(at, start + text.split(/\s+/).length * 380 + 300), isFinal: true };
  });
  const coverage: Coverage = {};
  for (const [itemId, quote] of Object.entries(t.quotes)) {
    const seg = segments.find((s) => s.text.includes(quote));
    coverage[itemId] = { itemId, status: "said", evidenceQuote: quote, startMs: seg?.startMs, endMs: seg?.endMs, confidence: "high", source: "live_judge" };
  }
  return {
    id: uuid(),
    projectId,
    idx,
    partId,
    startedAt: startedAt.toISOString(),
    endedAt: new Date(startedAt.getTime() + at).toISOString(),
    durationMs: at,
    segments,
    coverage,
    hasVideo: false,
    hasAudio: false,
    finalPassDone: true,
    keep: t.keep,
    preShot: true,
  };
}

/**
 * The judge's own shoot (/try): "5 money mistakes I made in my 20s" × Paisaurus (made up), a ~12-minute
 * long-form video in 7 parts. Five parts come already shot (MONEY_PRESHOT); the judge shoots MONEY_SHOOT.
 */
export function newMoneyProject(): Project {
  const parsed = parseScript(MONEY_SCRIPT);
  const brandSeg = parsed.segments.find((s) => s.isIntegration) ?? parsed.segments[0];
  const p = newProject({
    title: MONEY_TITLE,
    mode: "script",
    script: { rawText: MONEY_SCRIPT, source: "paste" },
    brief: { rawText: MONEY_BRIEF, source: "paste" },
    beats: parsed.segments.map((b) => ({ ...b, ...MONEY_PREP.parts[b.id] })),
    items: [
      ...parsed.pointers.map((i) => (MONEY_PREP.cues[i.id] ? { ...i, short: MONEY_PREP.cues[i.id] } : i)),
      ...MONEY_ITEMS.map((i) => ({ ...i, segmentId: i.nonSpoken || i.matchMode === "forbidden" ? undefined : brandSeg.id })),
    ],
    isDemo: true,
    confirmed: true,
  });
  // pre-shot takes are dated earlier today, a few minutes apart, in part order
  let clock = Date.now() - 60 * 60_000;
  for (const b of p.beats) {
    (MONEY_PRESHOT[b.id] ?? []).forEach((t, k) => {
      p.takes.push(preShotTake(p.id, b.id, k + 1, t, new Date(clock), b.targetSec));
      clock += ((b.targetSec ?? 60) + 120) * 1000;
    });
  }
  return p;
}

/** The submission's demo video, shot in OnCue (/pitch): five parts pitching OnCue, OnCue as the brand. */
export function newPitchProject(): Project {
  const parsed = parseScript(PITCH_SCRIPT);
  const brandSeg = parsed.segments.find((s) => s.isIntegration) ?? parsed.segments[0];
  return newProject({
    title: PITCH_TITLE,
    mode: "script",
    script: { rawText: PITCH_SCRIPT, source: "paste" },
    brief: { rawText: PITCH_BRIEF, source: "paste" },
    beats: parsed.segments.map((b) => ({ ...b, ...PITCH_PREP.parts[b.id] })),
    items: [
      ...parsed.pointers.map((i) => (PITCH_PREP.cues[i.id] ? { ...i, short: PITCH_PREP.cues[i.id] } : i)),
      ...PITCH_ITEMS.map((i) => ({ ...i, segmentId: brandSeg.id })),
    ],
    language: "en",
    isDemo: true,
    confirmed: true,
  });
}

/** React hook: live project state backed by localStorage. */
export function useProject(id: string | undefined) {
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  useEffect(() => {
    if (!id) return;
    setProject(getProject(id));
    const l = (p: Project) => p.id === id && setProject(p);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, [id]);
  const update = useCallback(
    (fn: (p: Project) => Project, opts?: { sync?: boolean }) => {
      if (!id) return;
      const cur = getProject(id);
      if (!cur) return;
      saveProject(fn(cur), opts);
    },
    [id],
  );
  return { project, update };
}

// ---------------- IndexedDB media ----------------

const DB = "sutradhar-record";
const STORE = "media";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putMedia(k: string, blob: Blob) {
  const db = await idb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // a quota failure usually aborts the transaction (QuotaExceededError) without an error event
    tx.onabort = () => reject(tx.error ?? new DOMException("IndexedDB write aborted", "AbortError"));
  });
}

export async function getMedia(k: string): Promise<Blob | null> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(k);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteMedia(k: string) {
  const db = await idb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export const videoKey = (takeId: string) => `${takeId}:video`;
export const audioKey = (takeId: string) => `${takeId}:audio`;
