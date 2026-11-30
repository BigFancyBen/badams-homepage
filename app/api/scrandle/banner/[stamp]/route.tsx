import { ImageResponse } from "next/og";
import { readSignedPayload } from "../../_lib/signing";
import { CARD_WIDTH, THEME } from "../../_lib/theme";

/**
 * The banner over a half-day's posts: "Vote" on the channel floor above the
 * day's cards, "Results" on the message the results thread hangs off. It is
 * there to make the start of each block obvious when scrolling the channel,
 * so it is short and loud and says nothing the cards do not.
 */
interface BannerPayload {
  /** Which block it heads. */
  k: "vote" | "results";
  /** Morning or happy hour. */
  s: "morning" | "evening";
  /** The day, as the channel names it — "Mon 30 Nov". */
  d: string;
  /** Retry counter. Only there to make a re-render a different URL. */
  r?: number;
}

const HEIGHT = 220;
const STRIPE = 16;

export async function GET(request: Request) {
  const result = await readSignedPayload<BannerPayload>(new URL(request.url));
  if (!result.ok) {
    return new Response(result.error, { status: result.status });
  }

  const { k, s, d } = result.payload;
  const color = k === "vote" ? THEME.accent : THEME.win;
  const kicker = s === "morning" ? "SCRANDLE · MORNING" : "SCRANDLE · HAPPY HOUR";
  const title = k === "vote" ? "Vote" : "Results";

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: THEME.bg,
        }}
      >
        <div style={{ display: "flex", width: STRIPE, backgroundColor: color }} />
        <div
          style={{
            display: "flex",
            flex: 1,
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 56px 0 44px",
            borderBottom: `2px solid ${THEME.hairline}`,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                color: THEME.muted,
                fontSize: 24,
                fontWeight: 700,
                letterSpacing: 6,
              }}
            >
              {kicker}
            </div>
            <div
              style={{
                display: "flex",
                color,
                fontSize: 104,
                fontWeight: 700,
                lineHeight: 1,
                marginTop: 8,
              }}
            >
              {title}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              color: THEME.text,
              fontSize: 48,
              fontWeight: 700,
            }}
          >
            {d}
          </div>
        </div>
      </div>
    ),
    { width: CARD_WIDTH, height: HEIGHT }
  );
}
