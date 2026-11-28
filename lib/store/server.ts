// Supabase access, server-side only (service role). Never import from client code.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "../types";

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

/** Upsert the whole project snapshot (the client keeps the primary copy in localStorage). */
export async function saveProject(p: Project) {
  if (!isUuid(p.id)) throw new Error("bad project id");
  const c = db();
  const { error: e1 } = await c.from("projects").upsert({
    id: p.id,
    title: p.title.slice(0, 200),
    updated_at: new Date().toISOString(),
    is_demo: !!p.isDemo,
    confusions: p.confusions ?? [],
  });
  if (e1) throw e1;
  await c.from("briefs").delete().eq("project_id", p.id);
  if (p.brief) await c.from("briefs").insert({ project_id: p.id, raw_text: p.brief.rawText, source: p.brief.source });
  await c.from("must_say_items").delete().eq("project_id", p.id);
  if (p.items.length) await c.from("must_say_items").insert(p.items.map((json) => ({ project_id: p.id, json })));
  await c.from("beats").delete().eq("project_id", p.id);
  if (p.beats.length) await c.from("beats").insert(p.beats.map((json, idx) => ({ project_id: p.id, idx, json })));
  await c.from("asr_confusions").delete().eq("project_id", p.id);
  if (p.confusions?.length)
    await c.from("asr_confusions").insert(p.confusions.map((x) => ({ project_id: p.id, heard: x.heard, canonical: x.canonical })));
  for (const t of p.takes) {
    if (!isUuid(t.id)) continue;
    const { error } = await c.from("takes").upsert({
      id: t.id,
      project_id: p.id,
      idx: t.idx,
      parent_take_id: isUuid(t.parentTakeId) ? t.parentTakeId : null,
      transcript: { segments: t.segments, sttProvider: t.sttProvider, offsetMs: t.offsetMs, durationMs: t.durationMs },
      coverage: { coverage: t.coverage, brandSpan: t.brandSpan, markedDoneAnyway: t.markedDoneAnyway, beatEvents: t.beatEvents, timing: t.timing },
      started_at: t.startedAt,
      ended_at: t.endedAt ?? null,
    });
    if (error) throw error;
  }
}

export async function deleteTake(projectId: string, takeId: string) {
  if (!isUuid(projectId) || !isUuid(takeId)) return;
  await db().from("takes").delete().eq("id", takeId).eq("project_id", projectId);
}
