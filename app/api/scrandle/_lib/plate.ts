import sharp from "sharp";
import { BUCKET_BASE, PLATE_FILE } from "./bucket";

/**
 * A miss is cached as well, briefly. Uncached, every made-up hash is a
 * function run and a read against the bucket, and there are 2^256 of them to
 * ask for. A day is short enough that a photograph which turns up later is
 * not locked out for long — and the bucket is written before the puzzle that
 * names it, so in practice a real one is never asked for early.
 */
const MISS = {
  status: 404,
  headers: { "cache-control": "public, max-age=3600, s-maxage=86400" },
};

/**
 * A photograph from the bucket, resized so its longer edge is at most
 * `maxEdge`. Only a name that looks like one of the bucket's own photographs
 * is fetched, so this cannot be pointed at anything else.
 */
export async function plateResponse(
  file: string,
  maxEdge: number
): Promise<Response> {
  if (!PLATE_FILE.test(file)) {
    return new Response("Not a plate", MISS);
  }

  try {
    const source = await fetch(`${BUCKET_BASE}/dishes/${file}`);
    if (source.status === 404) return new Response("Not found", MISS);
    if (!source.ok) return new Response("Bucket unavailable", { status: 502 });

    // `rotate()` with no angle applies the EXIF orientation, which is how a
    // phone records a portrait photograph in the first place.
    const bytes = await sharp(Buffer.from(await source.arrayBuffer()), {
      failOn: "none",
    })
      .rotate()
      .resize(maxEdge, maxEdge, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();

    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": "image/jpeg",
        // `s-maxage` is the one Vercel's CDN reads; without it only the
        // browser caches, and every new visitor runs the resize again.
        "cache-control":
          "public, max-age=31536000, s-maxage=31536000, immutable",
      },
    });
  } catch {
    return new Response("Could not resize", { status: 502 });
  }
}
