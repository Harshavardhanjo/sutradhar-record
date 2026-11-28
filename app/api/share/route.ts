import { limit } from "@/lib/ratelimit";
import { customAlphabet } from "nanoid";
import { db, dbAvailable, isUuid, saveProject } from "@/lib/store/server";
import { buildReport, verifyReport } from "@/lib/report";
import type { Project } from "@/lib/types";
import { handleError, jsonError } from "../_util";

export const maxDuration = 30;
const slugId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 10);

// multipart: project (JSON), takeId, snippet_<itemId> (audio/wav, ≤ 5 s each)
export async function POST(req: Request) {
  const limited = limit(req, "share");
  if (limited) return limited;
  try {
    if (!dbAvailable()) return jsonError("Sharing needs the database, which isn't configured on this deployment.", 503);
    const form = await req.formData();
    const project = JSON.parse(String(form.get("project") ?? "{}")) as Project;
    const takeId = String(form.get("takeId") ?? "");
    const take = project.takes?.find((t) => t.id === takeId);
    if (!isUuid(project.id) || !take) return jsonError("Unknown take.");
    await saveProject(project);
    const report = verifyReport(buildReport(project, take), project, take);
    const slug = slugId();
    const c = db();
    for (const it of report.items) {
      const f = form.get(`snippet_${it.id}`);
      if (!(f instanceof File) || f.size > 600_000 || !it.evidenceQuote) continue;
      const path = `${slug}/${it.id}.wav`;
      const { error } = await c.storage.from("snippets").upload(path, f, { contentType: "audio/wav", upsert: true });
      if (!error) it.snippetUrl = c.storage.from("snippets").getPublicUrl(path).data.publicUrl;
    }
    const { error } = await c.from("reports").insert({ project_id: project.id, json: report, share_slug: slug });
    if (error) throw error;
    return Response.json({ slug });
  } catch (e) {
    return handleError(e);
  }
}
