import { limit } from "@/lib/ratelimit";
import { customAlphabet } from "nanoid";
import { db, dbAvailable, ensureProjectRow, writeKeyFrom } from "@/lib/store/server";
import { parseProject, StoreError } from "@/lib/store/schema";
import { wavDurationSec } from "@/lib/store/wav";
import { buildReport, verifyReport } from "@/lib/report";
import { handleError, jsonError } from "../_util";

export const maxDuration = 30;
const slugId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 10);

// multipart: project (JSON), takeId, localOnly ("1" when the project is kept on this device only), snippet_<itemId> (audio/wav, ≤ 5 s each)
export async function POST(req: Request) {
  const limited = limit(req, "share");
  if (limited) return limited;
  try {
    if (!dbAvailable()) return jsonError("Sharing needs the database, which isn't configured on this deployment.", 503);
    const form = await req.formData();
    const raw = String(form.get("project") ?? "{}");
    if (raw.length > 2_000_000) return jsonError("Request too large.", 413);
    const project = parseProject(JSON.parse(raw));
    const takeId = String(form.get("takeId") ?? "");
    const take = project.takes.find((t) => t.id === takeId);
    if (!take) return jsonError("Unknown take.");
    // Only the project row is needed for the report's foreign key. The full sync is /api/projects:
    // a part take sends a part-filtered project here, and saving that would drop the other parts' items (L2).
    // A "this device only" project (review F6): keep the row as forgetProject left it, with no title or
    // confusions, so sharing one take doesn't put the project's details back on the server.
    const localOnly = form.get("localOnly") === "1";
    await ensureProjectRow(localOnly ? { ...project, title: "Untitled", confusions: [] } : project, writeKeyFrom(req));
    const report = verifyReport(buildReport(project, take), project, take);
    const slug = slugId();
    const c = db();
    for (const it of report.items) {
      const f = form.get(`snippet_${it.id}`);
      if (!(f instanceof File) || f.size > 600_000 || !it.evidenceQuote) continue;
      const bytes = await f.arrayBuffer();
      if (wavDurationSec(bytes) === null) continue; // not a short PCM WAV (L8)
      const path = `${slug}/${it.id.replace(/[^\w-]/g, "_")}.wav`;
      const { error } = await c.storage.from("snippets").upload(path, bytes, { contentType: "audio/wav", upsert: true });
      if (!error) it.snippetUrl = c.storage.from("snippets").getPublicUrl(path).data.publicUrl;
    }
    // takeId lets "Delete this take" find and remove this page later (H1).
    const { error } = await c.from("reports").insert({ project_id: project.id, json: { ...report, takeId: take.id }, share_slug: slug });
    if (error) throw error;
    return Response.json({ slug });
  } catch (e) {
    if (e instanceof StoreError) return jsonError(e.message, e.status);
    if (e instanceof SyntaxError) return jsonError("Invalid project JSON.");
    return handleError(e);
  }
}
