import { closeSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { LITE_EXHIBITS, type SizedExhibit } from "./exhibits";

/**
 * Server only: the museum's exhibits with each picture's pixel size, read from the files in
 * /public when the page is built. The wall is planned from the pictures' shapes before any of
 * them loads, and reading them here means there is no list of sizes to keep beside the pictures.
 */

const PUBLIC = path.join(process.cwd(), "public");

/** The pixel size of a WebP, PNG or JPEG from its header, or null. */
function imageSize(file: string): [number, number] | null {
  let b: Buffer;
  try {
    const fd = openSync(file, "r");
    b = Buffer.alloc(64 * 1024);
    b = b.subarray(0, readSync(fd, b, 0, b.length, 0));
    closeSync(fd);
  } catch {
    return null;
  }
  if (b.length > 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === "VP8L") {
      const v = b.readUInt32LE(21);
      return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)];
    }
  }
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    /* JPEG: walk the segments to the frame header */
    let at = 2;
    while (at + 9 < b.length && b[at] === 0xff) {
      const marker = b[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
      at += 2 + b.readUInt16BE(at + 2);
    }
  }
  return null;
}

let cached: SizedExhibit[] | null = null;

export function sizedExhibits(): SizedExhibit[] {
  if (cached) return cached;
  const out = LITE_EXHIBITS.map((x) => ({
    ...x,
    images: x.images.map((src) => {
      const size = imageSize(path.join(PUBLIC, src));
      if (!size) console.warn(`[museum] no size for ${src}: hung as 16:9`);
      return { src, w: size?.[0] ?? 16, h: size?.[1] ?? 9 };
    }),
  }));
  if (process.env.NODE_ENV === "production") cached = out;
  return out;
}
