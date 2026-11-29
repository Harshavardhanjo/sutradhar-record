// Supabase access, server-side only (service role). Never import from client code.
import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "../types";
import { StoreError } from "./schema";

let sb: SupabaseClient | null = null;

export function dbAvailable() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function db(): SupabaseClient {
  if (!dbAvailable()) throw new Error("Supabase is not configured");
  if (!sb) {
    sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return sb;
}

/** Tests only (lib/store/store.test.ts): swap in an in-memory fake. */
export function setDbClientForTests(c: SupabaseClient | null) {
  sb = c;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

/**
 * A row id that is the same every time the same project saves the same thing (UUID v5 layout over SHA-1).
 * Child rows (brief, items, beats, confusions) are upserted on it, so two overlapping syncs write the
 * same rows instead of duplicating them, and a failed sync never leaves a project empty (L3).
 */
export function stableId(...parts: string[]): string {
  const h = createHash("sha1").update(parts.join("\u0000")).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

function check(error: unknown, what: string) {
  if (error) throw Object.assign(new Error(`${what}: ${(error as { message?: string }).message ?? "failed"}`), { cause: error });
}

/** Keep the last row per id (Postgres refuses to upsert the same id twice in one statement). */
function dedupe<T extends { id: string }>(rows: T[]): T[] {
  return [...new Map(rows.map((r) => [r.id, r])).values()];
}

const inList = (ids: string[]) => `(${ids.join(",")})`;

/** Upsert `rows` for the project, then delete the project's other rows in that table. */
async function replaceChildren(c: SupabaseClient, table: string, projectId: string, rows: ({ id: string } & Record<string, unknown>)[]) {
  const unique = dedupe(rows);
  if (unique.length) {
    const { error } = await c.from(table).upsert(unique);
    check(error, `${table} upsert`);
  }
  let del = c.from(table).delete().eq("project_id", projectId);
  if (unique.length) del = del.not("id", "in", inList(unique.map((r) => r.id)));
  const { error } = await del;
  check(error, `${table} cleanup`);
}

/**
 * Save the whole project snapshot. The client keeps the primary copy in localStorage, so the snapshot
 * is the truth: server takes that are no longer in it were deleted on the device and are purged here
 * too (H1), with their pickups, proof pages and snippet files.
 * Returns the share slugs that were removed, so the caller can expire the cached share pages.
 */
export async function saveProject(p: Project, writeKey?: string | null): Promise<{ removedSlugs: string[] }> {
  if (!isUuid(p.id)) throw new StoreError("bad project id");
  const c = db();
  const access = await assertCanWrite(p.id, writeKey);

  // A take id is a primary key: never let one project's sync move another project's take (M5).
  const takeIds = p.takes.map((t) => t.id).filter(isUuid);
  if (takeIds.length) {
    const { data, error } = await c.from("takes").select("id, project_id").in("id", takeIds);
    check(error, "takes lookup");
    if ((data ?? []).some((r) => r.project_id !== p.id)) throw new StoreError("A take in this project belongs to another project.", 409);
  }

  await upsertProjectRow(p, access);

  await replaceChildren(
    c,
    "briefs",
    p.id,
    p.brief ? [{ id: stableId(p.id, "brief"), project_id: p.id, raw_text: p.brief.rawText, source: p.brief.source }] : [],
  );
  await replaceChildren(
    c,
    "must_say_items",
    p.id,
    p.items.map((json) => ({ id: stableId(p.id, "item", json.id), project_id: p.id, json })),
  );
  await replaceChildren(
    c,
    "beats",
    p.id,
    p.beats.map((json, idx) => ({ id: stableId(p.id, "beat", json.id), project_id: p.id, idx, json })),
  );
  await replaceChildren(
    c,
    "asr_confusions",
    p.id,
    (p.confusions ?? []).map((x) => ({ id: stableId(p.id, "confusion", x.heard, x.canonical), project_id: p.id, heard: x.heard, canonical: x.canonical })),
  );

  // Main takes before pickups, one statement, parent links only to takes in this snapshot.
  const known = new Set(takeIds);
  const takes = p.takes
    .filter((t) => isUuid(t.id))
    .sort((a, b) => Number(!!a.parentTakeId) - Number(!!b.parentTakeId))
    .map((t) => ({
      id: t.id,
      project_id: p.id,
      idx: t.idx,
      parent_take_id: isUuid(t.parentTakeId) && known.has(t.parentTakeId) ? t.parentTakeId : null,
      transcript: { segments: t.segments, sttProvider: t.sttProvider, offsetMs: t.offsetMs, durationMs: t.durationMs },
      coverage: { coverage: t.coverage, brandSpan: t.brandSpan, markedDoneAnyway: t.markedDoneAnyway, beatEvents: t.beatEvents, timing: t.timing },
      started_at: t.startedAt,
      ended_at: t.endedAt ?? null,
    }));
  if (takes.length) {
    const { error } = await c.from("takes").upsert(dedupe(takes));
    check(error, "takes upsert");
  }

  const { data: onServer, error } = await c.from("takes").select("id").eq("project_id", p.id);
  check(error, "takes list");
  const stale = (onServer ?? []).map((r) => r.id as string).filter((id) => !known.has(id));
  return purgeTakes(p.id, stale);
}

/** Make sure the `projects` row exists and is current (title, demo flag, confusions). Nothing else. */
export async function ensureProjectRow(p: Project, writeKey?: string | null) {
  if (!isUuid(p.id)) throw new StoreError("bad project id");
  await upsertProjectRow(p, await assertCanWrite(p.id, writeKey));
}

async function upsertProjectRow(p: Project, access: WriteAccess) {
  const { error } = await db()
    .from("projects")
    .upsert({
      id: p.id,
      title: p.title.slice(0, 200),
      updated_at: new Date().toISOString(),
      is_demo: !!p.isDemo,
      confusions: p.confusions ?? [],
      // first writer claims the project; an existing claim is never changed
      ...(access.enforced ? { write_key_hash: access.hash } : {}),
    });
  check(error, "projects upsert");
}

type ReportRow = { id: string; share_slug: string; json: { takeId?: string; takeIdx?: number; durationMs?: number } | null };

/**
 * Delete takes from the server with everything that hangs off them: their pickups, the proof pages
 * (`reports` rows) made from them and the snippet files under each page's slug (H1).
 * Reports made before `takeId` was stored are matched on take number + duration.
 */
export async function purgeTakes(projectId: string, takeIds: string[]): Promise<{ removedSlugs: string[] }> {
  const ids = takeIds.filter(isUuid);
  if (!isUuid(projectId) || !ids.length) return { removedSlugs: [] };
  const c = db();

  const { data: pickups, error: e1 } = await c.from("takes").select("id").eq("project_id", projectId).in("parent_take_id", ids);
  check(e1, "pickups lookup");
  const all = [...new Set([...ids, ...(pickups ?? []).map((r) => r.id as string)])];

  const { data: takeRows, error: e2 } = await c.from("takes").select("id, idx, transcript").eq("project_id", projectId).in("id", all);
  check(e2, "takes lookup");
  const legacy = (takeRows ?? []).map((t) => ({ idx: t.idx as number, durationMs: (t.transcript as { durationMs?: number } | null)?.durationMs }));

  const { data: reports, error: e3 } = await c.from("reports").select("id, share_slug, json").eq("project_id", projectId);
  check(e3, "reports lookup");
  const doomed = ((reports ?? []) as ReportRow[]).filter((r) => {
    const j = r.json ?? {};
    if (j.takeId) return all.includes(j.takeId);
    return legacy.some((t) => t.idx === j.takeIdx && t.durationMs !== undefined && t.durationMs === j.durationMs);
  });

  for (const r of doomed) await removeSnippets(r.share_slug);
  if (doomed.length) {
    const { error } = await c.from("reports").delete().in("id", doomed.map((r) => r.id));
    check(error, "reports delete");
  }
  // Pickups first: their parent link would only be nulled, not cascaded.
  const pickupIds = all.filter((id) => !ids.includes(id));
  if (pickupIds.length) {
    const { error } = await c.from("takes").delete().eq("project_id", projectId).in("id", pickupIds);
    check(error, "pickups delete");
  }
  const { error: e4 } = await c.from("takes").delete().eq("project_id", projectId).in("id", ids);
  check(e4, "takes delete");
  return { removedSlugs: doomed.map((r) => r.share_slug) };
}

/** Remove every snippet file under one share slug. */
export async function removeSnippets(slug: string) {
  if (!/^[a-z0-9]{6,20}$/.test(slug)) return;
  const bucket = db().storage.from("snippets");
  const { data, error } = await bucket.list(slug, { limit: 1000 });
  check(error, "snippets list");
  const paths = (data ?? []).map((f) => `${slug}/${f.name}`);
  if (paths.length) {
    const { error: e } = await bucket.remove(paths);
    check(e, "snippets remove");
  }
}

// ---------------- per-browser write key (M5) ----------------
// Each browser keeps a random key in localStorage and sends it as a header. The server stores only its
// SHA-256 in projects.write_key_hash (migration 0002). The first write claims a project; after that, a
// write with another key (or none) gets a 403. Until the migration is applied the column doesn't exist,
// and nothing is enforced, so the live site keeps working either way.

export const WRITE_KEY_HEADER = "x-oncue-write-key";
const KEY_RE = /^[0-9a-f]{32,128}$/;
const MISSING_COLUMN = new Set(["42703", "PGRST204"]); // Postgres "undefined column", PostgREST "column not in schema cache"

export const hashWriteKey = (k: string) => createHash("sha256").update(k).digest("hex");

/** The key from a request header, if it looks like one. */
export function writeKeyFrom(req: Request): string | null {
  const k = req.headers.get(WRITE_KEY_HEADER)?.trim().toLowerCase() ?? "";
  return KEY_RE.test(k) ? k : null;
}

type WriteAccess = { enforced: false } | { enforced: true; hash: string | null };

/** Throws a 403 StoreError when the project is claimed by another browser's key. */
export async function assertCanWrite(projectId: string, writeKey?: string | null): Promise<WriteAccess> {
  const { data, error } = await db().from("projects").select("id, write_key_hash").eq("id", projectId).maybeSingle();
  if (error && MISSING_COLUMN.has((error as { code?: string }).code ?? "")) return { enforced: false };
  check(error, "projects lookup");
  const stored = (data?.write_key_hash as string | null | undefined) ?? null;
  const mine = writeKey ? hashWriteKey(writeKey) : null;
  if (stored && stored !== mine) throw new StoreError("This project was created in another browser, so it can't be changed from here.", 403);
  return { enforced: true, hash: stored ?? mine };
}

/**
 * "Keep this project on this device only": delete everything the sync stored for it (brief, items,
 * beats, confusions, takes and their pickups). Proof pages the creator already shared, with their
 * clips, stay live (the brand has the link) until the take they came from is deleted.
 */
export async function forgetProject(projectId: string, writeKey?: string | null) {
  if (!isUuid(projectId)) throw new StoreError("bad project id");
  const c = db();
  const { data: row, error: e0 } = await c.from("projects").select("id").eq("id", projectId).maybeSingle();
  check(e0, "projects lookup");
  if (!row) return;
  await assertCanWrite(projectId, writeKey);
  for (const table of ["briefs", "must_say_items", "beats", "asr_confusions"]) {
    const { error } = await c.from(table).delete().eq("project_id", projectId);
    check(error, `${table} delete`);
  }
  const { error: e1 } = await c.from("takes").delete().eq("project_id", projectId).not("parent_take_id", "is", null);
  check(e1, "pickups delete");
  const { error: e2 } = await c.from("takes").delete().eq("project_id", projectId);
  check(e2, "takes delete");
  // keep the row (shared reports point at it) but drop what it says about the project
  const { error: e3 } = await c.from("projects").update({ title: "Untitled", confusions: [], updated_at: new Date().toISOString() }).eq("id", projectId);
  check(e3, "projects update");
}
