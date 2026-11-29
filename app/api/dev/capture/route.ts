// N7: dev-only. Saves a captured take (16 kHz PCM WAV) and its labelled expected result under
// fixtures/audio/, which is gitignored. A production build answers 404 and never touches the disk.
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { wavDurationSec } from "@/lib/store/wav";
import { ClipFile } from "@/lib/dev/clip";
import { MAX_CLIP_BYTES, MAX_CLIP_MS } from "@/lib/dev/capture";

const MAX_WAV_BYTES = MAX_CLIP_BYTES + 44; // header + MAX_CLIP_MS of 16 kHz mono 16-bit
/** The multipart body: the WAV, the label JSON and the form's own framing. */
const MAX_BODY_BYTES = MAX_WAV_BYTES + 256 * 1024;
/** Enough clips for any test set; stops a runaway (or hostile) client filling the disk. */
const MAX_FILES = 400;

/**
 * `next dev` can be shared through a Cloudflare quick tunnel (HANDOFF §4a), and NODE_ENV is not "production"
 * there. Only the machine itself may save clips: the Host must be localhost and any Origin must match it, so a
 * tunnel visitor can't fill the disk or rewrite a clip's labels (which would let a real false ✓ score as right).
 */
function fromThisMachine(req: Request): boolean {
  const host = (req.headers.get("host") ?? "").toLowerCase();
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  if (!local) return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/** fmt is the first chunk (wavDurationSec allows only fmt + data): mono, 16 kHz, 16-bit. */
function is16kMono16(buf: ArrayBuffer): boolean {
  const v = new DataView(buf);
  return v.getUint16(22, true) === 1 && v.getUint32(24, true) === 16_000 && v.getUint16(34, true) === 16;
}

export async function POST(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  if (!fromThisMachine(req)) return new Response("Not found", { status: 404 });
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) return Response.json({ error: "Clip is too long." }, { status: 413 });
  try {
    const form = await req.formData();
    const wav = form.get("wav");
    const meta = form.get("meta");
    if (!(wav instanceof Blob) || typeof meta !== "string") return Response.json({ error: "Need wav and meta." }, { status: 400 });
    if (wav.size > MAX_WAV_BYTES) return Response.json({ error: "Clip is too long." }, { status: 400 });
    const buf = await wav.arrayBuffer();
    if (wavDurationSec(buf, MAX_CLIP_MS / 1000) === null || !is16kMono16(buf))
      return Response.json({ error: "Not a 16 kHz mono 16-bit PCM WAV." }, { status: 400 });
    const parsed = ClipFile.safeParse(JSON.parse(meta));
    if (!parsed.success) return Response.json({ error: `Bad label file (${parsed.error.issues[0]?.path.join(".") || "body"}).` }, { status: 400 });
    const clip = parsed.data;
    const dir = path.join(process.cwd(), "fixtures", "audio");
    await mkdir(dir, { recursive: true });
    if ((await readdir(dir)).length >= MAX_FILES) return Response.json({ error: `fixtures/audio already has ${MAX_FILES} files.` }, { status: 507 });
    // The id is checked by the schema (rc-[a-z0-9-]), so it can't climb out of the folder. "wx": never
    // overwrite a clip that's already there (ids are fresh per save).
    await writeFile(path.join(dir, `${clip.id}.wav`), Buffer.from(buf), { flag: "wx" });
    await writeFile(path.join(dir, `${clip.id}.json`), JSON.stringify(clip, null, 2) + "\n", { flag: "wx" });
    return Response.json({ ok: true, saved: [`fixtures/audio/${clip.id}.wav`, `fixtures/audio/${clip.id}.json`] });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST") return Response.json({ error: "A clip with this id already exists." }, { status: 409 });
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
