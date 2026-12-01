import { llmAvailable, MODEL_FAST } from "@/lib/llm/client";
import { sttConfig } from "@/lib/stt/server";
import { dbAvailable } from "@/lib/store/server";
import { fastJudgeProvider } from "@/lib/llm/fastJudge";

export const dynamic = "force-dynamic";

// Which services are configured (no secrets returned).
export async function GET() {
  const stt = sttConfig();
  const fj = fastJudgeProvider();
  return Response.json({ llm: llmAvailable(), stt: stt.provider, sttProviders: stt.available, db: dbAvailable(), liveJudge: fj ? `${fj.id}/${fj.model}` : MODEL_FAST });
}
