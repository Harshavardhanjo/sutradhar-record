import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { notFound } from "next/navigation";
import { budgetLimits } from "@/lib/budget";
import { summarize, type OpsRow, type OpsSummary, type Spread } from "@/lib/ops";
import { opsKeyOk } from "@/lib/opsAuth";
import { db, dbAvailable } from "@/lib/store/server";

// N6: tick speed and cost per take, for the team. Open it as /ops?key=<OPS_SECRET>.
// Numbers only: takes are numbered 1..N, and the query selects coverage->timing, never the transcript,
// evidence quotes, project titles or ids. Read-only SELECTs.

export const dynamic = "force-dynamic";
// no-referrer: the key is in the URL, so it must never ride along in a Referer header
export const metadata: Metadata = { title: "Ops — OnCue", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** The most recent takes read per load. A take's timing JSON is a few KB at most. */
const TAKE_LIMIT = 500;

type Spend = { state: "ok"; usd: number; calls: number } | { state: "none" } | { state: "missing" } | { state: "error" };
type OpsData = { summary: OpsSummary; spend: Spend; day: string; generatedAt: string };

/** `relation does not exist` (Postgres) or `not in the schema cache` (PostgREST): migration 0002 not applied. */
const isMissingTable = (e: { code?: string; message?: string }) => e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? "");

async function readSpend(day: string): Promise<Spend> {
  const { data, error } = await db().from("daily_spend").select("calls, usd").eq("day", day).maybeSingle();
  if (error) return isMissingTable(error) ? { state: "missing" } : { state: "error" };
  if (!data) return { state: "none" };
  return { state: "ok", usd: Number(data.usd ?? 0), calls: Number(data.calls ?? 0) };
}

// Cached like the share page (unstable_cache, since Cache Components are off), but for a minute: these
// numbers move with every take. A failed takes read throws, so an error is never cached.
const load = unstable_cache(
  async (): Promise<OpsData> => {
    const day = new Date().toISOString().slice(0, 10); // UTC, the same day lib/budget.ts counts in
    const { data, error } = await db()
      .from("takes")
      .select("started_at, timing:coverage->timing")
      // newest by the server-set created_at: started_at comes from the client, so a take synced with a far-future
      // date would stay "newest" and push every real take out of the window
      .order("created_at", { ascending: false })
      .limit(TAKE_LIMIT);
    if (error) throw error;
    return { summary: summarize((data ?? []) as OpsRow[]), spend: await readSpend(day), day, generatedAt: new Date().toISOString() };
  },
  ["ops-summary"],
  { tags: ["ops"], revalidate: 60 },
);

const sec = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);
const msf = (ms: number | null) => (ms === null ? "–" : `${Math.round(ms).toLocaleString("en-IN")} ms`);
const usdf = (v: number | null | undefined, dp = 4) => (v === null || v === undefined ? "–" : `$${v.toFixed(dp)}`);
const int = (v: number) => v.toLocaleString("en-IN");

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="nb-card p-4">
      <p className="text-xs font-bold uppercase tracking-wide opacity-70">{label}</p>
      <p className="tabular text-2xl font-black">{value}</p>
      {sub && <p className="text-xs opacity-70">{sub}</p>}
    </div>
  );
}

function SpreadRow({ label, s, fmt }: { label: string; s: Spread; fmt: (n: number | null) => string }) {
  return (
    <tr className="border-t border-black/20">
      <td className="py-1 pr-3">{label}</td>
      <td className="tabular py-1 pr-3 text-right">{int(s.n)}</td>
      <td className="tabular py-1 pr-3 text-right">{fmt(s.p50)}</td>
      <td className="tabular py-1 text-right">{fmt(s.p90)}</td>
    </tr>
  );
}

export default async function OpsPage(props: PageProps<"/ops">) {
  const { key } = await props.searchParams;
  if (!opsKeyOk(Array.isArray(key) ? key[0] : key)) notFound();

  if (!dbAvailable())
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="font-display text-2xl font-black">Ops</h1>
        <p className="mt-2">No database is configured, so there are no synced takes to read.</p>
      </main>
    );

  let d: OpsData;
  try {
    d = await load();
  } catch (e) {
    console.warn(`[ops] takes read failed: ${(e as { message?: string })?.message ?? e}`);
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="font-display text-2xl font-black">Ops</h1>
        <p className="mt-2">Couldn&apos;t read takes from the database. Try again in a minute.</p>
      </main>
    );
  }

  const { summary: s, spend } = d;
  const lim = budgetLimits();
  const takes = [...s.takes].reverse(); // newest first on screen; numbers stay oldest = 1
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-6">
      <header>
        <h1 className="font-display text-3xl font-black">Ops: tick speed and cost</h1>
        <p className="text-sm opacity-70">
          The last {int(s.takes.length)} synced takes. Measured on creators&apos; devices and sent with each take; $ is estimated from token counts
          and list prices. Cached for a minute (made {d.generatedAt.slice(11, 19)} UTC).
        </p>
      </header>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="AI tick, p50" value={sec(s.ticks.ai.p50)} sub={`p90 ${sec(s.ticks.ai.p90)} · ${int(s.ticks.ai.n)} ticks`} />
        <Tile label="Judge call, p50" value={msf(s.judgeMs.p50)} sub={`p90 ${msf(s.judgeMs.p90)} · ${int(s.judgeMs.n)} calls`} />
        <Tile label="Est. $ per take, p50" value={usdf(s.usdPerTake.p50)} sub={`p90 ${usdf(s.usdPerTake.p90)} · ${int(s.withUsage)} takes with tokens`} />
        <Tile
          label="Budget used today"
          value={spend.state === "ok" ? usdf(spend.usd, 2) : spend.state === "none" ? "$0.00" : "–"}
          sub={
            spend.state === "ok"
              ? `of $${lim.usd} · ${int(spend.calls)} of ${int(lim.calls)} calls`
              : spend.state === "none"
                ? `of $${lim.usd} · no calls counted yet`
                : spend.state === "missing"
                  ? "daily_spend table not set up (migration 0002)"
                  : "couldn't read daily_spend"
          }
        />
      </section>

      <section className="nb-card p-4">
        <h2 className="font-display text-lg font-black">Words → ✓, by how the line ticked</h2>
        <p className="text-xs opacity-70">From the end of the spoken words to the tick on screen. Local = exact or script match on the device; AI = live judge; final = full-take check after stop.</p>
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase opacity-70">
              <th className="py-1 pr-3">Path</th>
              <th className="py-1 pr-3 text-right">Ticks</th>
              <th className="py-1 pr-3 text-right">p50</th>
              <th className="py-1 text-right">p90</th>
            </tr>
          </thead>
          <tbody>
            <SpreadRow label="Local" s={s.ticks.local} fmt={sec} />
            <SpreadRow label="AI (live judge)" s={s.ticks.ai} fmt={sec} />
            <SpreadRow label="Final pass" s={s.ticks.final} fmt={sec} />
            <SpreadRow label="Judge call (server ms)" s={s.judgeMs} fmt={msf} />
            <SpreadRow label="Final-pass call (round trip)" s={s.finalMs} fmt={msf} />
          </tbody>
        </table>
      </section>

      <section className="nb-card p-4">
        <h2 className="font-display text-lg font-black">Tokens, all takes with tokens</h2>
        <p className="tabular text-sm">
          {int(s.usage.calls)} calls · {int(s.usage.in)} in · {int(s.usage.out)} out · {int(s.usage.cacheRead)} cache read · {int(s.usage.cacheWrite)} cache write ·
          est. {usdf(s.usage.usd, 2)}
        </p>
        <p className="text-xs opacity-70">Takes saved before token counts were recorded show “–”. Deepgram minutes are not included.</p>
      </section>

      <section className="nb-card overflow-x-auto p-4">
        <h2 className="font-display text-lg font-black">Per take</h2>
        <table className="mt-2 w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase opacity-70">
              <th className="py-1 pr-3">Take</th>
              <th className="py-1 pr-3">Day</th>
              <th className="py-1 pr-3 text-right">Ticks</th>
              <th className="py-1 pr-3 text-right">Tick p50</th>
              <th className="py-1 pr-3 text-right">Judge calls</th>
              <th className="py-1 pr-3 text-right">Judge p50</th>
              <th className="py-1 pr-3 text-right">Final</th>
              <th className="py-1 pr-3 text-right">Tokens in/out</th>
              <th className="py-1 text-right">Est. $</th>
            </tr>
          </thead>
          <tbody>
            {takes.map((t) => (
              <tr key={t.n} className="tabular border-t border-black/20">
                <td className="py-1 pr-3">{t.n}</td>
                <td className="py-1 pr-3">{t.day ?? "–"}</td>
                <td className="py-1 pr-3 text-right">{t.ticks}</td>
                <td className="py-1 pr-3 text-right">{sec(t.tickP50)}</td>
                <td className="py-1 pr-3 text-right">{t.judgeCalls}</td>
                <td className="py-1 pr-3 text-right">{msf(t.judgeP50)}</td>
                <td className="py-1 pr-3 text-right">{msf(t.finalMs)}</td>
                <td className="py-1 pr-3 text-right">{t.usage ? `${int(t.usage.in + t.usage.cacheRead + t.usage.cacheWrite)} / ${int(t.usage.out)}` : "–"}</td>
                <td className="py-1 text-right">{usdf(t.usage?.usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
