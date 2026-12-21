import { createHash } from "node:crypto";
import { crc32, inflateSync } from "node:zlib";

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 16_000_000;

export function validateNotebookPng(bytes: Buffer): void {
  const invalid = () => Object.assign(new Error("The notebook image must be a valid PNG"), { status: 400 });
  if (bytes.length < 57 || !bytes.subarray(0, 8).equals(signature)) throw invalid();
  let offset = 8, width = 0, height = 0, depth = 0, color = 0, interlace = 0, header = false, ended = false, palette = false, dataEnded = false;
  const compressed: Buffer[] = [];
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset), end = offset + length + 12;
    if (end > bytes.length) throw invalid();
    const kind = bytes.toString("ascii", offset + 4, offset + 8);
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) throw invalid();
    if (!header) {
      if (kind !== "IHDR" || length !== 13) throw invalid();
      width = bytes.readUInt32BE(offset + 8); height = bytes.readUInt32BE(offset + 12);
      depth = bytes[offset + 16]!; color = bytes[offset + 17]!; interlace = bytes[offset + 20]!;
      const allowed: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      if (!width || !height || width > 16384 || height > 16384 || width * height > MAX_PIXELS || !allowed[color!]?.includes(depth!) || bytes[offset + 18] !== 0 || bytes[offset + 19] !== 0 || ![0, 1].includes(bytes[offset + 20]!)) throw invalid();
      header = true;
    } else if (kind === "IHDR") throw invalid();
    if (kind === "PLTE") {
      if (palette || compressed.length || length === 0 || length > 768 || length % 3 || color === 0 || color === 4 || (color === 3 && length / 3 > 2 ** depth)) throw invalid();
      palette = true;
    }
    if (kind === "IDAT") {
      if (dataEnded || (color === 3 && !palette)) throw invalid();
      compressed.push(bytes.subarray(offset + 8, end - 4));
    } else if (compressed.length) dataEnded = true;
    if (kind === "IEND") { if (length !== 0 || end !== bytes.length) throw invalid(); ended = true; break; }
    offset = end;
  }
  if (!ended || !compressed.length) throw invalid();
  const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  const rows = passes.flatMap(([x, y, dx, dy]) => {
    const w = Math.ceil(Math.max(0, width - x!) / dx!), h = Math.ceil(Math.max(0, height - y!) / dy!);
    return w ? Array.from({ length: h }, () => Math.ceil(w * channels[color]! * depth / 8) + 1) : [];
  });
  const expected = rows.reduce((total, row) => total + row, 0);
  try {
    const decoded = inflateSync(Buffer.concat(compressed), { maxOutputLength: expected + 1 });
    if (decoded.length !== expected) throw invalid();
    let position = 0;
    for (const row of rows) { if (decoded[position]! > 4) throw invalid(); position += row; }
  } catch { throw invalid(); }
}

export function notebookUploadId(memberId: string, threadId: string, attemptId: string, bytes: Buffer): string {
  const value = createHash("sha256").update(JSON.stringify([memberId, threadId, attemptId])).update(bytes).digest().subarray(0, 16);
  value[6] = (value[6]! & 15) | 0x50;
  value[8] = (value[8]! & 63) | 0x80;
  const hex = value.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
