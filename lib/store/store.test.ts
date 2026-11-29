// Unit tests for the server store and the snippet check, against an in-memory Supabase fake.
// No network, no real database. Run: npx tsx lib/store/store.test.ts
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Take } from "../types";
import { parseProject, StoreError } from "./schema";
import { assertCanWrite, forgetProject, hashWriteKey, purgeTakes, saveProject, setDbClientForTests, stableId } from "./server";
import { wavDurationSec } from "./wav";

type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;

/** Just enough of supabase-js for lib/store/server.ts: from().select/upsert/delete + eq/in/not, storage list/remove. */
function fakeDb(opts: { noWriteKeyColumn?: boolean } = {}) {
  const tables = new Map<string, Row[]>();
  const files = new Set<string>();
  const t = (name: string) => tables.get(name) ?? (tables.set(name, []), tables.get(name)!);
  const get = (r: Row, col: string) => (col.includes("->>") ? (r[col.split("->>")[0]] as Row | null)?.[col.split("->>")[1]] : r[col]);
  function builder(name: string) {
    let op: "select" | "upsert" | "delete" | "update" = "select";
    let payload: Row[] = [];
    let single = false;
    let missingColumn = false;
    const filters: Filter[] = [];
    const b = {
      select(cols = "*") {
        op = "select";
        if (opts.noWriteKeyColumn && cols.includes("write_key_hash")) missingColumn = true;
        return b;
      },
      update(row: Row) {
        op = "update";
        payload = [row];
        return b;
      },
      maybeSingle() {
        single = true;
        return b;
      },
      upsert(rows: Row | Row[]) {
        op = "upsert";
        payload = Array.isArray(rows) ? rows : [rows];
        if (opts.noWriteKeyColumn && payload.some((r) => "write_key_hash" in r)) missingColumn = true;
        return b;
      },
      delete() {
        op = "delete";
        return b;
      },
      eq(col: string, v: unknown) {
        filters.push((r) => get(r, col) === v);
        return b;
      },
      in(col: string, vs: unknown[]) {
        filters.push((r) => vs.includes(get(r, col)));
        return b;
      },
      not(col: string, op: "in" | "is", list: string | null) {
        if (op === "is") filters.push((r) => get(r, col) != null);
        else {
          const vs = String(list).slice(1, -1).split(",");
          filters.push((r) => !vs.includes(String(get(r, col))));
        }
        return b;
      },
      then(resolve: (x: { data: Row[] | Row | null; error: null | { message: string; code?: string } }) => void) {
        if (missingColumn) return resolve({ data: null, error: { message: "column projects.write_key_hash does not exist", code: "42703" } });
        const rows = t(name);
        const match = (r: Row) => filters.every((f) => f(r));
        if (op === "upsert") {
          const ids = payload.map((r) => r.id);
          if (new Set(ids).size !== ids.length) return resolve({ data: null, error: { message: "ON CONFLICT DO UPDATE command cannot affect row a second time" } });
          for (const r of payload) {
            const i = rows.findIndex((x) => x.id === r.id);
            if (i >= 0) rows[i] = { ...rows[i], ...r };
            else rows.push({ ...r });
          }
          return resolve({ data: null, error: null });
        }
        if (op === "update") {
          rows.filter(match).forEach((r) => Object.assign(r, payload[0]));
          return resolve({ data: null, error: null });
        }
        if (op === "delete") {
          tables.set(name, rows.filter((r) => !match(r)));
          return resolve({ data: null, error: null });
        }
        const found = rows.filter(match).map((r) => ({ ...r }));
        return resolve({ data: single ? (found[0] ?? null) : found, error: null });
      },
    };
    return b;
  }
  const client = {
    from: builder,
    storage: {
      from: () => ({
        list: async (dir: string) => ({ data: [...files].filter((f) => f.startsWith(`${dir}/`)).map((f) => ({ name: f.slice(dir.length + 1) })), error: null }),
        remove: async (paths: string[]) => {
          paths.forEach((p) => files.delete(p));
          return { data: null, error: null };
        },
      }),
    },
  };
  return { client: client as unknown as SupabaseClient, tables, files, t };
}

const P = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const T1 = "33333333-3333-4333-8333-333333333333";
const T2 = "44444444-4444-4444-8444-444444444444";
const PICK = "55555555-5555-4555-8555-555555555555";

const take = (id: string, idx: number, extra: Partial<Take> = {}): Take => ({
  id,
  projectId: P,
  idx,
  startedAt: "2026-11-29T10:00:00Z",
  durationMs: 60_000 + idx,
  segments: [{ id: "s1", text: "use code CHAI42", startMs: 0, endMs: 1000, isFinal: true }],
  coverage: {},
  ...extra,
});
const project = (takes: Take[], over: Partial<Project> = {}): Project => ({
  id: P,
  title: "Test",
  createdAt: "2026-11-29T10:00:00Z",
  brief: { rawText: "brief", source: "paste" },
  items: [
    { id: "code", kind: "promo_code", textRequired: "CHAI42", matchMode: "exact", spokenForms: [], aliases: [], required: true, sourceQuote: "" },
    { id: "cta", kind: "cta", textRequired: "Subscribe", matchMode: "semantic", spokenForms: [], aliases: [], required: true, sourceQuote: "" },
  ],
  beats: [{ id: "b1", title: "Hook", cue: "" }],
  takes,
  confusions: [{ heard: "chai forty two", canonical: "CHAI42" }],
  ...over,
});

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
}

async function main() {
  process.env.SUPABASE_URL ||= "http://fake.local";
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "fake";
  console.log("lib/store tests");

  await test("stableId is a deterministic v5-layout UUID", () => {
    const a = stableId(P, "item", "code");
    assert.equal(a, stableId(P, "item", "code"));
    assert.notEqual(a, stableId(OTHER, "item", "code"));
    assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  await test("L3: saving twice (or two overlapping syncs) gives no duplicate rows", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    const p = project([take(T1, 1)]);
    await Promise.all([saveProject(p), saveProject(p)]);
    await saveProject(p);
    assert.equal(f.t("must_say_items").length, 2);
    assert.equal(f.t("beats").length, 1);
    assert.equal(f.t("briefs").length, 1);
    assert.equal(f.t("asr_confusions").length, 1);
    assert.equal(f.t("takes").length, 1);
  });

  await test("L3: removed items, beats and brief are deleted; legacy random-id rows are replaced", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    f.t("must_say_items").push({ id: "99999999-9999-4999-8999-999999999999", project_id: P, json: { id: "old" } });
    f.t("must_say_items").push({ id: "88888888-8888-4888-8888-888888888888", project_id: OTHER, json: { id: "keep" } });
    await saveProject(project([], { items: project([]).items.slice(0, 1), beats: [], brief: undefined }));
    assert.deepEqual(f.t("must_say_items").filter((r) => r.project_id === P).map((r) => (r.json as { id: string }).id), ["code"]);
    assert.equal(f.t("must_say_items").filter((r) => r.project_id === OTHER).length, 1, "other projects untouched");
    assert.equal(f.t("beats").length, 0);
    assert.equal(f.t("briefs").length, 0);
  });

  await test("M5: a take id that belongs to another project is refused, not moved", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    f.t("takes").push({ id: T1, project_id: OTHER, idx: 1 });
    await assert.rejects(saveProject(project([take(T1, 1)])), (e) => e instanceof StoreError && e.status === 409);
    assert.equal(f.t("takes")[0].project_id, OTHER);
  });

  await test("H1: purgeTakes removes the take, its pickups, its proof pages and their snippet files", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    await saveProject(project([take(T1, 1), take(PICK, 2, { parentTakeId: T1 }), take(T2, 3)]));
    assert.equal(f.t("takes").find((r) => r.id === PICK)?.parent_take_id, T1);
    f.t("reports").push({ id: "r1", project_id: P, share_slug: "abcdefgh23", json: { takeId: T1, takeIdx: 1 } });
    f.t("reports").push({ id: "r2", project_id: P, share_slug: "legacyslug", json: { takeIdx: 1, durationMs: 60_001 } }); // made before takeId was stored
    f.t("reports").push({ id: "r3", project_id: P, share_slug: "keepslug22", json: { takeId: T2, takeIdx: 3 } });
    ["abcdefgh23/code.wav", "abcdefgh23/cta.wav", "legacyslug/code.wav", "keepslug22/code.wav"].forEach((x) => f.files.add(x));
    const { removedSlugs } = await purgeTakes(P, [T1]);
    assert.deepEqual(removedSlugs.sort(), ["abcdefgh23", "legacyslug"]);
    assert.deepEqual(f.t("takes").map((r) => r.id), [T2]);
    assert.deepEqual(f.t("reports").map((r) => r.id), ["r3"]);
    assert.deepEqual([...f.files], ["keepslug22/code.wav"]);
  });

  await test("H1: a sync without a take deletes that take on the server", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    await saveProject(project([take(T1, 1), take(T2, 2)]));
    f.t("reports").push({ id: "r1", project_id: P, share_slug: "abcdefgh23", json: { takeId: T2 } });
    const { removedSlugs } = await saveProject(project([take(T1, 1)]));
    assert.deepEqual(f.t("takes").map((r) => r.id), [T1]);
    assert.deepEqual(removedSlugs, ["abcdefgh23"]);
  });

  await test("purgeTakes ignores non-UUIDs and other projects", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    f.t("takes").push({ id: T1, project_id: OTHER, idx: 1 });
    assert.deepEqual(await purgeTakes(P, ["nope", T1]), { removedSlugs: [] });
    assert.equal(f.t("takes").length, 1);
  });

  await test("M5: parseProject rejects bad bodies with a 400, keeps unknown fields", () => {
    assert.throws(() => parseProject({ id: P }), (e) => e instanceof StoreError && e.status === 400);
    assert.throws(() => parseProject({ ...project([]), id: "not-a-uuid" }), StoreError);
    assert.throws(() => parseProject({ ...project([]), takes: [{ ...take(T1, 1), id: "x" }] }), StoreError);
    const ok = parseProject({ ...project([take(T1, 1)]), shareSlug: "abc", mode: "script" });
    assert.equal(ok.shareSlug, "abc");
    assert.equal(ok.takes[0].segments[0].isFinal, true);
  });

  const wav = (seconds: number, rate = 16000, tail = 0) => {
    const n = Math.round(seconds * rate);
    const buf = new ArrayBuffer(44 + n * 2 + tail);
    const v = new DataView(buf);
    const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF");
    v.setUint32(4, 36 + n * 2, true);
    w(8, "WAVE");
    w(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    w(36, "data");
    v.setUint32(40, n * 2, true);
    return buf;
  };

  await test("L8: wavDurationSec accepts the client's 5 s PCM WAV, rejects long/other files", () => {
    assert.equal(wavDurationSec(wav(5)), 5);
    assert.equal(wavDurationSec(wav(6)), null, "longer than 5.5 s");
    assert.equal(wavDurationSec(wav(2, 16000, 1000)), null, "extra bytes after the data chunk");
    assert.equal(wavDurationSec(new TextEncoder().encode("<html>hello</html>".padEnd(100, " ")).buffer as ArrayBuffer), null);
    assert.equal(wavDurationSec(new ArrayBuffer(10)), null);
  });

  const KEY_A = "a".repeat(64);
  const KEY_B = "b".repeat(64);

  await test("M5: write key — first writer claims, another browser gets 403, the owner keeps writing", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    await saveProject(project([take(T1, 1)]), KEY_A);
    assert.equal(f.t("projects")[0].write_key_hash, hashWriteKey(KEY_A));
    await assert.rejects(saveProject(project([]), KEY_B), (e) => e instanceof StoreError && e.status === 403);
    await assert.rejects(saveProject(project([])), (e) => e instanceof StoreError && e.status === 403);
    await assert.rejects(assertCanWrite(P, KEY_B), StoreError);
    assert.equal(f.t("takes").length, 1, "nothing deleted by the refused writes");
    await saveProject(project([take(T1, 1), take(T2, 2)]), KEY_A);
    assert.equal(f.t("takes").length, 2);
  });

  await test("M5: a project synced before the migration (no hash) is claimed by the next writer", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    f.t("projects").push({ id: P, title: "old", write_key_hash: null });
    await saveProject(project([]), KEY_B);
    assert.equal(f.t("projects")[0].write_key_hash, hashWriteKey(KEY_B));
  });

  await test("M5: before the migration (no column) nothing is enforced and saves still work", async () => {
    const f = fakeDb({ noWriteKeyColumn: true });
    setDbClientForTests(f.client);
    await saveProject(project([take(T1, 1)]), KEY_A);
    await saveProject(project([take(T1, 1)]), KEY_B);
    await saveProject(project([take(T1, 1)]));
    assert.equal(f.t("projects").length, 1);
    assert.ok(!("write_key_hash" in f.t("projects")[0]));
    assert.deepEqual(await assertCanWrite(P, null), { enforced: false });
  });

  await test("H2: forgetProject deletes the synced copy but keeps shared proof pages", async () => {
    const f = fakeDb();
    setDbClientForTests(f.client);
    f.t("projects").push({ id: OTHER, title: "other" });
    await saveProject(project([take(T1, 1), take(PICK, 2, { parentTakeId: T1 })]), KEY_A);
    f.t("reports").push({ id: "r1", project_id: P, share_slug: "abcdefgh23", json: { takeId: T1 } });
    await assert.rejects(forgetProject(P, KEY_B), StoreError);
    await forgetProject(P, KEY_A);
    for (const tbl of ["briefs", "must_say_items", "beats", "asr_confusions", "takes"]) assert.equal(f.t(tbl).filter((r) => r.project_id === P).length, 0, tbl);
    assert.equal(f.t("reports").length, 1, "shared page stays");
    const row = f.t("projects").find((r) => r.id === P)!;
    assert.equal(row.title, "Untitled");
    await forgetProject("33333333-3333-4333-8333-000000000000", KEY_A); // unknown project: no-op
  });

  setDbClientForTests(null);
  console.log(`lib/store: ${passed} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
