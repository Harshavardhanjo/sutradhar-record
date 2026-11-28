import { dbAvailable, saveProject } from "@/lib/store/server";
import type { Project } from "@/lib/types";
import { handleError, readJson } from "../_util";

export const dynamic = "force-dynamic";

// Best-effort sync of the local project to Supabase.
export async function POST(req: Request) {
  try {
    if (!dbAvailable()) return Response.json({ saved: false, reason: "db not configured" });
    const p = await readJson<Project>(req, 2_000_000);
    await saveProject(p);
    return Response.json({ saved: true });
  } catch (e) {
    return handleError(e);
  }
}
