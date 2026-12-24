import { plateResponse } from "../../_lib/plate";

/**
 * One web-sized copy of a photograph from the Scrandle bucket, for the weekly
 * game at /scrandle/play.
 *
 * The originals are whatever the phone made — several megabytes each — so the
 * page cannot show them as they are. Next's image optimizer would resize them,
 * but it makes a separate copy for every screen width that asks, and each copy
 * counts against a monthly allowance that the whole site shares and that
 * breaks images everywhere when it runs out. Twenty photographs a puzzle at
 * five or six widths apiece was a tenth of that allowance a month.
 *
 * So this makes one copy per photograph, the same for every screen, and tells
 * the CDN to keep it for a year. The address is the photograph's hash, so the
 * copy can never go stale, and the tile and the thumbnail on the score screen
 * are the same file — the browser fetches it once. The crop is left to the
 * page, which already places the frame on the focal point in CSS; baking it in
 * here would make the copy depend on a number.
 *
 * ./large is the one other size, for a photograph that fills the screen.
 */

/** Twice the widest tile, for a dense screen. */
const MAX_EDGE = 960;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> }
) {
  const { file } = await params;
  return plateResponse(file, MAX_EDGE);
}
