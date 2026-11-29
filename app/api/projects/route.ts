import { revalidateTag } from "next/cache";
import { limit } from "@/lib/ratelimit";
import { dbAvailable, forgetProject, isUuid, saveProject, writeKeyFrom } from "@/lib/store/server";
import { parseProject, StoreError } from "@/lib/store/schema";
import { handleError, jsonError, readJson } from "../_util";

export const dynamic = "force-dynamic";

// Best-effort sync of the local project to Supabase. The body is the whole project snapshot;
// takes missing from it were deleted on the device and are deleted here too (see saveProject).
export async function POST(req: Request) {
  const limited = limit(req, "sync");
  if (limited) return limited;
  try {
    if (!dbAvailable()) return Response.json({ saved: false, reason: "db not configured" });
    const p = parseProject(await readJson<unknown>(req, 2_000_000));
    const { removedSlugs } = await saveProject(p, writeKeyFrom(req));
    for (const slug of removedSlugs) revalidateTag(`share:${slug}`, { expire: 0 });
    return Response.json({ saved: true });
  } catch (e) {
    if (e instanceof StoreError) return jsonError(e.message, e.status);
    if (e instanceof SyntaxError) return jsonError("Invalid JSON.");
    return handleError(e);
  }
}

// "Keep this project on this device only": DELETE /api/projects?id=<projectId> removes the synced copy
// (brief, checklist, takes). Proof pages already shared stay live until their take is deleted.
export async function DELETE(req: Request) {
  const limited = limit(req, "sync");
  if (limited) return limited;
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!isUuid(id)) return jsonError("Unknown project.");
    if (!dbAvailable()) return Response.json({ deleted: false, reason: "db not configured" });
    await forgetProject(id, writeKeyFrom(req));
    return Response.json({ deleted: true });
  } catch (e) {
    if (e instanceof StoreError) return jsonError(e.message, e.status);
    return handleError(e);
  }
}
