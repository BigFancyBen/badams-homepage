import { plateResponse } from "../../../_lib/plate";

/**
 * The copy for a photograph that fills the screen: the enlarged view and the
 * full-screen layout of /scrandle/play. Fetched only by those, so the ordinary
 * tiles stay light.
 */
const MAX_EDGE = 1600;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> }
) {
  const { file } = await params;
  return plateResponse(file, MAX_EDGE);
}
