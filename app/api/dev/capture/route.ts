// N7: dev-only. Saves a captured take (16 kHz PCM WAV) and its labelled expected result under
// fixtures/audio/, which is gitignored. A production build answers 404 and never touches the disk.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { wavDurationSec } from "@/lib/store/wav";
import { ClipFile } from "@/lib/dev/clip";
import { MAX_CLIP_BYTES, MAX_CLIP_MS } from "@/lib/dev/capture";

const MAX_WAV_BYTES = MAX_CLIP_BYTES + 44; // header + MAX_CLIP_MS of 16 kHz mono 16-bit

export async function POST(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  try {
    const form = await req.formData();
    const wav = form.get("wav");
    const meta = form.get("meta");
    if (!(wav instanceof Blob) || typeof meta !== "string") return Response.json({ error: "Need wav and meta." }, { status: 400 });
    if (wav.size > MAX_WAV_BYTES) return Response.json({ error: "Clip is too long." }, { status: 400 });
    const buf = await wav.arrayBuffer();
    if (wavDurationSec(buf, MAX_CLIP_MS / 1000) === null) return Response.json({ error: "Not a 16-bit PCM WAV." }, { status: 400 });
    const parsed = ClipFile.safeParse(JSON.parse(meta));
    if (!parsed.success) return Response.json({ error: `Bad label file (${parsed.error.issues[0]?.path.join(".") || "body"}).` }, { status: 400 });
    const clip = parsed.data;
    const dir = path.join(process.cwd(), "fixtures", "audio");
    await mkdir(dir, { recursive: true });
    // The id is checked by the schema (rc-[a-z0-9-]), so it can't climb out of the folder.
    await writeFile(path.join(dir, `${clip.id}.wav`), Buffer.from(buf));
    await writeFile(path.join(dir, `${clip.id}.json`), JSON.stringify(clip, null, 2) + "\n");
    return Response.json({ ok: true, saved: [`fixtures/audio/${clip.id}.wav`, `fixtures/audio/${clip.id}.json`] });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
