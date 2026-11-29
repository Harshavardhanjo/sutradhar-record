// Checks that an uploaded proof snippet really is a short PCM WAV (L8), so the public `snippets`
// bucket can't be used to host arbitrary files. Pure function: unit-tested in lib/store/store.test.ts.

export const MAX_SNIPPET_SEC = 5.5;

/** Duration in seconds if `buf` is a RIFF/WAVE PCM file no longer than `maxSec`, else null. */
export function wavDurationSec(buf: ArrayBuffer, maxSec = MAX_SNIPPET_SEC): number | null {
  if (buf.byteLength < 44) return null;
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let byteRate = 0;
  let dataBytes = -1;
  for (let o = 12; o + 8 <= buf.byteLength; ) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === "fmt ") {
      if (o + 8 + 16 > buf.byteLength) return null;
      const format = v.getUint16(o + 8, true);
      if (format !== 1) return null; // PCM only: that is all the client ever makes
      byteRate = v.getUint32(o + 16, true);
    } else if (id === "data") {
      dataBytes = size;
      // the data chunk must end the file: no room for anything else riding along
      if (o + 8 + size + (size % 2) !== buf.byteLength && o + 8 + size !== buf.byteLength) return null;
      break;
    } else return null; // only fmt + data, which is all the client writes
    o += 8 + size + (size % 2);
  }
  if (byteRate <= 0 || dataBytes < 0) return null;
  const sec = dataBytes / byteRate;
  return sec > maxSec ? null : sec;
}
