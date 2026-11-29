import { revalidateTag } from "next/cache";
import { limit } from "@/lib/ratelimit";
import { assertCanWrite, dbAvailable, isUuid, purgeTakes, writeKeyFrom } from "@/lib/store/server";
import { StoreError } from "@/lib/store/schema";
import { handleError, jsonError } from "../../_util";

export const dynamic = "force-dynamic";

// "Delete this take" (H1): removes the take, its pickups, the proof pages made from it and their
// audio snippets from the server. The device copy is deleted by the client.
// DELETE /api/takes/<takeId>?project=<projectId>
export async function DELETE(req: Request, ctx: RouteContext<"/api/takes/[id]">) {
  const limited = limit(req, "sync");
  if (limited) return limited;
  try {
    const { id } = await ctx.params;
    const projectId = new URL(req.url).searchParams.get("project");
    if (!isUuid(id) || !isUuid(projectId)) return jsonError("Unknown take.");
    if (!dbAvailable()) return Response.json({ deleted: false, reason: "db not configured" });
    await assertCanWrite(projectId, writeKeyFrom(req));
    const { removedSlugs } = await purgeTakes(projectId, [id]);
    for (const slug of removedSlugs) revalidateTag(`share:${slug}`, { expire: 0 });
    return Response.json({ deleted: true, removedShares: removedSlugs.length });
  } catch (e) {
    if (e instanceof StoreError) return jsonError(e.message, e.status);
    return handleError(e);
  }
}
