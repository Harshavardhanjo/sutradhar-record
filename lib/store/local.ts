"use client";
// Local-first storage: project JSON in localStorage, media blobs in IndexedDB.
// Supabase sync is best-effort (POST /api/projects) so the app works offline-ish and
// without a database. Video never leaves the device unless the user chooses.

import { useCallback, useEffect, useState } from "react";
import type { Project } from "../types";
import { DEMO_BEATS, DEMO_BRIEF, DEMO_ITEMS, DEMO_PREP, DEMO_SCRIPT } from "../demo";
import { CHAI_BRIEF, CHAI_ITEMS, CHAI_PREP, CHAI_SCRIPT } from "../chai";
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

export function listProjects(): Project[] {
  if (typeof window === "undefined") return [];
  const ids: string[] = JSON.parse(localStorage.getItem(INDEX) ?? "[]");
  return ids.map(getProject).filter((p): p is Project => !!p);
}

export function getProject(id: string): Project | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(key(id));
  return raw ? (JSON.parse(raw) as Project) : null;
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(p: Project) => void>();

export function saveProject(p: Project, opts: { sync?: boolean } = {}) {
  try {
    localStorage.setItem(key(p.id), JSON.stringify(p));
  } catch (e) {
    console.warn("localStorage full?", e);
  }
  const ids: string[] = JSON.parse(localStorage.getItem(INDEX) ?? "[]");
  if (!ids.includes(p.id)) localStorage.setItem(INDEX, JSON.stringify([p.id, ...ids].slice(0, 50)));
  for (const l of listeners) l(p);
  if (opts.sync !== false) {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) }).catch(() => {});
    }, 1500);
  }
}

export function deleteProject(id: string) {
  localStorage.removeItem(key(id));
  const ids: string[] = JSON.parse(localStorage.getItem(INDEX) ?? "[]");
  localStorage.setItem(INDEX, JSON.stringify(ids.filter((x) => x !== id)));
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
