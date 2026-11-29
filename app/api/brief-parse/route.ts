import { limit } from "@/lib/ratelimit";
import { handleError, jsonError } from "../_util";

export const maxDuration = 30;

// PDF/DOCX → text, server-side (FOUNDATION §4).
export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  try {
    // Refuse oversized uploads before buffering them (same 8 MB limit as below, plus form overhead).
    if (Number(req.headers.get("content-length") ?? 0) > 9 * 1024 * 1024) return jsonError("File too large (max 8 MB).", 413);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("No file uploaded.");
    if (file.size > 8 * 1024 * 1024) return jsonError("File too large (max 8 MB).");
    const buf = new Uint8Array(await file.arrayBuffer());
    const name = file.name.toLowerCase();
    let text = "";
    if (name.endsWith(".pdf") || file.type === "application/pdf") {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(buf);
      const out = await extractText(pdf, { mergePages: true });
      text = Array.isArray(out.text) ? out.text.join("\n") : out.text;
    } else if (name.endsWith(".docx")) {
      const mammoth = await import("mammoth");
      const out = await mammoth.extractRawText({ buffer: Buffer.from(buf) });
      text = out.value;
    } else if (name.endsWith(".txt") || name.endsWith(".md")) {
      text = new TextDecoder().decode(buf);
    } else {
      return jsonError("Upload a PDF, DOCX or TXT file.");
    }
    text = text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) return jsonError("Couldn't read any text from that file. Try pasting it instead.");
    return Response.json({ text });
  } catch (e) {
    return handleError(e);
  }
}
