import { setState } from "./db";
import { DiscordError, editMessage, logToDiscord } from "./discord";
import type { Env } from "./types";

/**
 * The edit that marks an old card as closed and strips its buttons.
 *
 * Discord rations edits to messages more than an hour old, and every card is a
 * day old by the time it closes. A morning closes half a dozen at once, so the
 * ration does run out. This edit is only signposting, so it must not stop the
 * closes queued behind it: one that Discord turns away for now is kept in
 * `state` and sent again on a later tick.
 */

/** One row per message, so two edits being parked cannot drop one another. */
const PARKED = "parked_edit:";
/** Each one is a call to Discord out of the tick's fifty. */
const PARKED_PER_TICK = 5;
/** Once Discord says no, how long to park edits without asking again. */
const REST_MS = 60_000;

let restingUntil = 0;

interface ParkedEdit {
  channelId: string;
  payload: unknown;
}

/** Whether the same edit could succeed later. A deleted card never will. */
function isTemporary(error: unknown): boolean {
  if (!(error instanceof DiscordError)) return true;
  return error.status === 429 || error.status >= 500;
}

function rest(error: unknown): void {
  if (error instanceof DiscordError && error.status === 429) {
    restingUntil = Date.now() + REST_MS;
  }
}

/** Never throws for anything Discord says. */
export async function settleCard(
  env: Env,
  messageId: string,
  payload: unknown,
  channelId: string = env.DISCORD_CHANNEL_ID
): Promise<void> {
  if (Date.now() >= restingUntil) {
    try {
      await editMessage(env, messageId, payload, channelId);
      return;
    } catch (error) {
      if (!isTemporary(error)) {
        await logToDiscord(env, `Card not marked closed: ${String(error)}`);
        return;
      }
      rest(error);
    }
  }
  const parked: ParkedEdit = { channelId, payload };
  await setState(env, PARKED + messageId, JSON.stringify(parked));
}

/** Sends the edits earlier ticks had to park. Run before the closes. */
export async function settleParkedCards(env: Env): Promise<void> {
  const rows = await env.DB.prepare(
    "SELECT key, value FROM state WHERE key >= ? AND key < ? ORDER BY key LIMIT ?"
  )
    .bind(PARKED, `${PARKED}~`, PARKED_PER_TICK)
    .all<{ key: string; value: string }>();

  for (const { key, value } of rows.results ?? []) {
    const { channelId, payload } = JSON.parse(value) as ParkedEdit;
    try {
      await editMessage(env, key.slice(PARKED.length), payload, channelId);
    } catch (error) {
      if (isTemporary(error)) {
        rest(error);
        return;
      }
      await logToDiscord(env, `Card not marked closed: ${String(error)}`);
    }
    await env.DB.prepare("DELETE FROM state WHERE key = ?").bind(key).run();
  }
}
