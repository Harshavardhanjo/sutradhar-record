import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { db, dbAvailable } from "@/lib/store/server";
import type { Report } from "@/lib/report";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Proof of delivery — OnCue", robots: { index: false } };

const KIND: Record<string, string> = {
  promo_code: "Promo code",
  url: "URL",
  brand_name: "Brand name",
  product_name: "Product",
  price_offer: "Price / offer",
  talking_point: "Talking point",
  cta: "Call to action",
  disclosure: "Disclosure",
  qualification: "Qualification",
  forbidden_claim: "Never-say line",
};
const ICON: Record<string, { i: string; cls: string; label: string }> = {
  said: { i: "✓", cls: "bg-emerald-500/15 border-emerald-500/50 text-emerald-300", label: "Said" },
  maybe: { i: "?", cls: "bg-amber-500/15 border-amber-400/60 text-amber-200", label: "Unclear" },
  missing: { i: "✗", cls: "bg-zinc-800 border-zinc-700 text-zinc-400", label: "Not said" },
  forbidden: { i: "!", cls: "bg-red-500/20 border-red-500/70 text-red-200", label: "Forbidden line said" },
};

function fmt(ms?: number) {
  if (ms === undefined || ms === null) return "";
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// A proof page never changes once it's made, so the DB read is cached (latency review #8: ~1 s TTFB
// uncached). Deleting the take expires it via revalidateTag(`share:<slug>`) in the delete/sync routes.
// unstable_cache rather than `use cache`: Cache Components are off (next.config.ts), and these entries
// should survive a redeploy. A DB error throws, so a failure is never cached as "not found".
function load(slug: string): Promise<Report | null> {
  if (!dbAvailable() || !/^[a-z0-9]{6,20}$/.test(slug)) return Promise.resolve(null);
  return unstable_cache(
    async () => {
      const { data, error } = await db().from("reports").select("json").eq("share_slug", slug).maybeSingle();
      if (error) throw error;
      return (data?.json as Report) ?? null;
    },
    ["share-report", slug],
    { tags: [`share:${slug}`], revalidate: 86_400 },
  )();
}

export default async function SharePage(props: PageProps<"/share/[slug]">) {
  const { slug } = await props.params;
  const r = await load(slug);
  if (!r)
    return (
      <main className="mx-auto max-w-lg p-6 text-center">
        <h1 className="text-xl font-bold">Proof page not found</h1>
        <p className="mt-2 text-sm text-zinc-400">The link may be wrong or was deleted.</p>
      </main>
    );
  const req = r.items.filter((i) => i.required && i.matchMode !== "forbidden" && !i.nonSpoken);
  const saidCount = req.filter((i) => i.status === "said").length;
  const forbidden = r.items.filter((i) => i.matchMode === "forbidden" && i.status === "forbidden");
  const shown = r.items.filter((i) => i.matchMode !== "forbidden" || i.status === "forbidden");
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
      <header className="space-y-1">
        <p className="rounded-lg border border-amber-400/60 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          <b>Self-reported by the creator.</b> The transcript came from the creator&apos;s own device. OnCue checks the quotes against it but can&apos;t confirm it independently.
        </p>
        <p className="text-sm text-zinc-500">Proof of delivery, made with OnCue</p>
        <h1 className="text-2xl font-bold">{r.title}</h1>
        <p className="text-sm text-zinc-400">
          Take {r.takeIdx}, {fmt(r.durationMs)} long, shared {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
        </p>
        <p className={`text-lg font-semibold ${saidCount === req.length ? "text-emerald-400" : "text-amber-300"}`}>
          {saidCount} of {req.length} required lines said{forbidden.length ? `. ${forbidden.length} ruled-out line(s) spoken` : ""}
        </p>
        {r.brandSpan && (
          <p className="text-sm text-zinc-300">
            Brand section: {fmt(r.brandSpan.startMs)} – {fmt(r.brandSpan.endMs)} (disclosure label should cover this span for videos 2+ min)
          </p>
        )}
      </header>

      <ul className="space-y-2">
        {shown.map((i) => {
          const m = ICON[i.nonSpoken ? "missing" : i.status];
          return (
            <li key={i.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3">
              <div className="flex items-start gap-3">
                <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-bold ${m.cls}`}>{i.nonSpoken ? "▢" : m.i}</span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold">{i.textRequired}</p>
                  <p className="text-xs text-zinc-500">
                    {KIND[i.kind] ?? i.kind}: {i.nonSpoken ? "on-screen item, check the edit" : m.label}
                    {i.startMs !== undefined ? `, at ${fmt(i.startMs)}` : i.fromPickup ? ", in a pickup clip" : ""}
                  </p>
                  {i.evidenceQuote && <p className="text-sm text-zinc-200">&ldquo;{i.evidenceQuote}&rdquo;</p>}
                  {i.reason && i.status !== "said" && <p className="text-xs text-amber-200">{i.reason}</p>}
                  {i.snippetUrl && <audio controls preload="none" src={i.snippetUrl} className="mt-1 h-9 w-full" />}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {r.markedDoneAnyway && req.some((i) => i.status !== "said") && (
        <p className="text-sm text-amber-200">The creator marked this take as done although some lines were not detected.</p>
      )}

      <footer className="space-y-2 border-t border-zinc-800 pt-4 text-xs text-zinc-500">
        <p>
          This page is a <b>helper, not legal proof</b>. Lines are detected automatically from speech recognition; quotes are the exact words transcribed. Check
          the final edited video.
        </p>
        <p>
          Compliance notes are based on the{" "}
          <a className="underline" href="https://www.ascionline.in/the-asci-code/guidelines/" target="_blank" rel="noreferrer">
            ASCI influencer guidelines
          </a>{" "}
          — check the latest rules. Not legal advice.
        </p>
      </footer>
    </main>
  );
}
