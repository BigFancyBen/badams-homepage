import {
  allowedMentions,
  discardThread,
  editMessage,
  openThread,
  postMessage,
  type Upload,
} from "./discord";
import { dayLabel, describeItems, digestSlot, type DigestSlot } from "./schedule";
import type { DiscordMessage, Env } from "./types";

/**
 * Two posts a day in the channel, at most.
 *
 * Everything the bot says goes into one of two threads a day: the morning one
 * (yesterday's results, the day's cooking, whichever weekly round or contest
 * is due, the standings, the Scrandle) and the happy-hour one (drinks). Each
 * thread hangs off one channel message, and that message is rewritten at the
 * end of every tick that added to it, so it always says what is inside — "5 results,
 * 5 matchups and the place round."
 *
 * Which thread is decided by the local clock, not by who is posting: anything
 * before 1pm local is morning, anything after is happy hour. The schedule in
 * wrangler.toml puts every slot on one of two hours, so in practice a tick
 * either fills the morning thread or the evening one. A retry at an odd hour
 * or a hand-driven admin post still lands in that half of the day's thread
 * rather than opening a third.
 *
 * The thread is opened by the first post of its half-day, not before — a slot
 * where nothing is due leaves no headline over nothing — and taken down again
 * if that first post then fails.
 */

/**
 * A week on Discord's idle timer, the longest it offers. A thread's messages
 * are edited for days after its last post — cards close a day later, a
 * caption contest runs two — and an edit into an archived thread is refused.
 */
const ARCHIVE_AFTER_A_WEEK = 10080;

interface DigestRow {
  day: string;
  slot: DigestSlot;
  thread_id: string;
  starter_message_id: string;
  items: string;
  shown: number;
  created_at: number;
}

function title(slot: DigestSlot, now: number, env: Env): string {
  const day = dayLabel(now, env.LOCAL_TIME_ZONE);
  return slot === "morning" ? `Scrandle — ${day}` : `Happy hour — ${day}`;
}

function headline(slot: DigestSlot, now: number, env: Env, items: string[]) {
  return {
    content: `**${title(slot, now, env)}.** ${describeItems(items)}`,
    allowed_mentions: { parse: [] },
  };
}

async function readDigest(
  env: Env,
  day: string,
  slot: DigestSlot
): Promise<DigestRow | null> {
  return env.DB.prepare("SELECT * FROM digests WHERE day = ? AND slot = ?")
    .bind(day, slot)
    .first<DigestRow>();
}

/**
 * Posts into the current half-day's thread, opening it if this is the first
 * thing in it, and adds `item` to the list its headline is built from. The
 * headline itself is rewritten once, by flushDigestHeadlines at the end of
 * the tick, not once per post — a morning is a dozen posts, and Workers Free
 * allows fifty subrequests a run.
 *
 * `item` is the phrase the headline lists this post as — "a matchup", "a
 * result", "the place round". The three in PLURALS are counted when they
 * repeat; anything else is listed once however often it comes.
 *
 * Returns the message and the thread it is in, which the caller writes on its
 * row: every later edit of the message and every link to it needs the thread.
 */
export async function postToDigest(
  env: Env,
  now: number,
  item: string,
  payload: Record<string, unknown>,
  files: Upload[] = []
): Promise<{ message: DiscordMessage; threadId: string }> {
  const { day, slot } = digestSlot(now, env.LOCAL_TIME_ZONE);

  let row = await readDigest(env, day, slot);
  let opened: { id: string; starterMessageId: string } | null = null;

  if (!row) {
    opened = await openThread(
      env,
      headline(slot, now, env, [item]),
      title(slot, now, env),
      ARCHIVE_AFTER_A_WEEK
    );
    await env.DB.prepare(
      "INSERT OR IGNORE INTO digests (day, slot, thread_id, starter_message_id, shown, created_at) " +
        "VALUES (?, ?, ?, ?, 1, ?)"
    )
      .bind(day, slot, opened.id, opened.starterMessageId, now)
      .run();
    row = await readDigest(env, day, slot);
    // Lost a race with a concurrent request that opened one first: use
    // theirs, and take ours down rather than leave two headlines.
    if (row && row.thread_id !== opened.id) {
      await discardThread(env, opened);
      opened = null;
    }
    if (!row) throw new Error("Failed to record the digest thread");
  }

  let message: DiscordMessage;
  try {
    message = await postMessage(
      env,
      { allowed_mentions: allowedMentions(env), ...payload },
      row.thread_id,
      files
    );
  } catch (error) {
    // A thread opened for a post that never arrived comes down again, or the
    // channel carries a headline over an empty thread.
    if (opened) {
      await discardThread(env, opened);
      await env.DB.prepare("DELETE FROM digests WHERE day = ? AND slot = ?")
        .bind(day, slot)
        .run();
    }
    throw error;
  }

  // Appended in SQL rather than read-modify-write, so two posts landing at
  // once cannot drop one another.
  await env.DB.prepare(
    "UPDATE digests SET items = json_insert(items, '$[#]', ?) WHERE day = ? AND slot = ?"
  )
    .bind(item, day, slot)
    .run();

  return { message, threadId: row.thread_id };
}

/**
 * Rewrites the headline of every recent thread whose list has grown since it
 * was last written, so it says what is inside. Once per tick and after each
 * admin post, rather than once per post. Best effort: it is signposting, and
 * whatever it misses the next call catches.
 */
export async function flushDigestHeadlines(env: Env, now: number): Promise<void> {
  const stale = await env.DB.prepare(
    "SELECT * FROM digests WHERE created_at > ? AND json_array_length(items) != shown"
  )
    .bind(now - 3 * 24 * 60 * 60 * 1000)
    .all<DigestRow>();

  for (const row of stale.results ?? []) {
    const items = JSON.parse(row.items) as string[];
    try {
      await editMessage(
        env,
        row.starter_message_id,
        headline(row.slot, row.created_at, env, items)
      );
      await env.DB.prepare("UPDATE digests SET shown = ? WHERE day = ? AND slot = ?")
        .bind(items.length, row.day, row.slot)
        .run();
    } catch {
      // Left for the next call.
    }
  }
}
