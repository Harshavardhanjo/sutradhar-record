import { llmAvailable } from "@/lib/llm/client";
import { sttConfig } from "@/lib/stt/server";
import { dbAvailable } from "@/lib/store/server";

export const dynamic = "force-dynamic";

// Which services are configured (no secrets returned).
export async function GET() {
  const stt = sttConfig();
  return Response.json({ llm: llmAvailable(), stt: stt.provider, sttProviders: stt.available, db: dbAvailable() });
}
