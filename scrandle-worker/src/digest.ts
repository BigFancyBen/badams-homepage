import {
  allowedMentions,
  discardThread,
  editMessage,
  openThread,
  postMessage,
  type Upload,
} from "./discord";
import {
  dayLabel,
  describeItems,
  digestSlot,
  type DigestKind,
  type DigestSlot,
} from "./schedule";
import { bannerImageUrl, renderCard } from "./images";
import type { DiscordMessage, Env } from "./types";

/**
 * Two posting times a day: the morning (yesterday's results, the day's
 * cooking, whichever weekly round or contest is due, the standings) and happy
 * hour (drinks).
 *
 * What is open to vote on goes on the channel floor, where the photographs
 * show without opening anything. What just closed — results and standings —
 * goes into one results thread per half-day, hung off one channel message
 * that is rewritten at the end of every tick that added to it, so it always
 * says what is inside: "5 results and the standings." Results and voting
 * were once one thread; mixed together they made a scroll nobody could find
 * their way around, and the cards were hidden behind a click.
 *
 * Wherever a post lands, the first one of each topic carries a heading —
 * "Today's cooking", "Place round", "Caption contest" — so the turn from one
 * kind of thing to the next is visible at a glance. It is a markdown heading
 * on that post rather than a post of its own, which would cost a subrequest a
 * topic. Each block also opens with a rendered banner (app/api/scrandle/
 * banner): a "Vote" message of its own over the cards on the floor, and a
 * "Results" image on the message the results thread hangs off. One render a
 * block, and a text heading in its place when the render does not come back.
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
export const ARCHIVE_AFTER_A_WEEK = 10080;

/**
 * What a post is, for the digest: whether it goes in the results thread or on
 * the channel floor, the heading over its topic, and the phrase the results
 * thread's headline lists it as.
 */
export interface Topic {
  kind: DigestKind;
  /** Heading over the first post of this topic in its thread. */
  section: string;
  /**
   * "a matchup", "a result", "the place round". The phrases in PLURALS
   * (schedule.ts) are counted when they repeat; anything else is listed once.
   */
  item: string;
}

/** The topics every caller posts under, so the headings stay consistent. */
export const TOPICS = {
  matchup: { kind: "voting", section: "🍳 Today's cooking", item: "a matchup" },
  drinkMatchup: { kind: "voting", section: "🍸 Drinks", item: "a drink matchup" },
  captionContest: {
    kind: "voting",
    section: "✍️ Caption contest",
    item: "a caption contest",
  },
  captionVote: { kind: "voting", section: "✍️ Caption contest", item: "the caption vote" },
  matchupResult: { kind: "results", section: "⚔️ Matchups", item: "a result" },
  roundResult: { kind: "results", section: "🏅 Rounds", item: "a result" },
  captionResult: { kind: "results", section: "✍️ Caption contest", item: "a result" },
  standings: { kind: "results", section: "📊 Standings", item: "the standings" },
} satisfies Record<string, Topic>;

/** A ranking round's ballot: "Place round", "Pasta round", "Placement round". */
export function roundTopic(name: string, item: string): Topic {
  return { kind: "voting", section: `🏅 ${name}`, item };
}

interface DigestRow {
  day: string;
  slot: DigestSlot;
  kind: DigestKind;
  thread_id: string;
  starter_message_id: string;
  items: string;
  shown: number;
  last_section: string | null;
  created_at: number;
}

/** "Results — Mon 30 Nov", "Happy hour results — Mon 30 Nov". */
function title(slot: DigestSlot, now: number, env: Env): string {
  const day = dayLabel(now, env.LOCAL_TIME_ZONE);
  return slot === "morning" ? `Results — ${day}` : `Happy hour results — ${day}`;
}

/** "Vote — Mon 30 Nov", "Happy hour vote — Mon 30 Nov": the floor's header. */
function voteTitle(slot: DigestSlot, now: number, env: Env): string {
  const day = dayLabel(now, env.LOCAL_TIME_ZONE);
  return slot === "morning" ? `Vote — ${day}` : `Happy hour vote — ${day}`;
}

/**
 * The rendered banner that opens a block: "Vote" over the cards on the floor,
 * "Results" on the message the results thread hangs off. Null when it would
 * not render, and the block opens with text alone.
 */
async function banner(
  env: Env,
  kind: "vote" | "results",
  day: string,
  slot: DigestSlot,
  now: number
): Promise<Upload | null> {
  return renderCard(`banner-${kind}.png`, (attempt) =>
    bannerImageUrl(
      env,
      `${day}-${slot}-${kind}`,
      { kind, slot, day: dayLabel(now, env.LOCAL_TIME_ZONE) },
      attempt
    )
  );
}

function headline(slot: DigestSlot, now: number, env: Env, items: string[]) {
  return {
    content: `🏆 **${title(slot, now, env)}.** ${describeItems(items)}`,
    allowed_mentions: { parse: [] },
  };
}

/**
 * A voting half-day has a row too, with no thread, so the topic of its newest
 * post is remembered and the heading goes over the first of each topic only.
 */
const NO_THREAD = "";

async function readDigest(
  env: Env,
  day: string,
  slot: DigestSlot,
  kind: DigestKind
): Promise<DigestRow | null> {
  return env.DB.prepare("SELECT * FROM digests WHERE day = ? AND slot = ? AND kind = ?")
    .bind(day, slot, kind)
    .first<DigestRow>();
}

/**
 * Puts the topic's heading over the post's text. Discord gives a heading
 * space of its own, so it reads as a break between topics without a blank
 * line or a separate post.
 */
function withHeading(
  payload: Record<string, unknown>,
  section: string
): Record<string, unknown> {
  const content = typeof payload.content === "string" ? payload.content : "";
  return { ...payload, content: content ? `### ${section}\n${content}` : `### ${section}` };
}

/**
 * Posts a result into the current half-day's results thread, opening it if
 * this is the first thing in it, and adds the topic's item to the list its
 * headline is built from — or, for something to vote on, posts it on the
 * channel floor. The headline is rewritten once, by flushDigestHeadlines at
 * the end of the tick, not once per post — a morning is a dozen posts, and
 * Workers Free allows fifty subrequests a run.
 *
 * The post carries its topic's heading when the post before it (in the thread,
 * or the bot's last on the floor that half-day) was about something else.
 *
 * Returns the message and the thread it is in, null for the channel floor,
 * which the caller writes on its row: every later edit of the message and
 * every link to it needs the thread.
 */
export async function postToDigest(
  env: Env,
  now: number,
  topic: Topic,
  payload: Record<string, unknown>,
  files: Upload[] = []
): Promise<{ message: DiscordMessage; threadId: string | null }> {
  const { day, slot } = digestSlot(now, env.LOCAL_TIME_ZONE);
  const { kind, section, item } = topic;

  if (kind === "voting") return postToFloor(env, now, topic, payload, files);

  let row = await readDigest(env, day, slot, kind);
  let opened: { id: string; starterMessageId: string } | null = null;

  if (!row) {
    const image = await banner(env, "results", day, slot, now);
    opened = await openThread(
      env,
      headline(slot, now, env, [item]),
      title(slot, now, env),
      ARCHIVE_AFTER_A_WEEK,
      image ? [image] : []
    );
    await env.DB.prepare(
      "INSERT OR IGNORE INTO digests " +
        "(day, slot, kind, thread_id, starter_message_id, shown, created_at) " +
        "VALUES (?, ?, ?, ?, ?, 1, ?)"
    )
      .bind(day, slot, kind, opened.id, opened.starterMessageId, now)
      .run();
    row = await readDigest(env, day, slot, kind);
    // Lost a race with a concurrent request that opened one first: use
    // theirs, and take ours down rather than leave two headlines.
    if (row && row.thread_id !== opened.id) {
      await discardThread(env, opened);
      opened = null;
    }
    if (!row) throw new Error("Failed to record the digest thread");
  }

  const body = row.last_section === section ? payload : withHeading(payload, section);

  let message: DiscordMessage;
  try {
    message = await postMessage(
      env,
      { allowed_mentions: allowedMentions(env), ...body },
      row.thread_id,
      files
    );
  } catch (error) {
    // A thread opened for a post that never arrived comes down again, or the
    // channel carries a headline over an empty thread.
    if (opened) {
      await discardThread(env, opened);
      await env.DB.prepare("DELETE FROM digests WHERE day = ? AND slot = ? AND kind = ?")
        .bind(day, slot, kind)
        .run();
    }
    throw error;
  }

  // Appended in SQL rather than read-modify-write, so two posts landing at
  // once cannot drop one another.
  await env.DB.prepare(
    "UPDATE digests SET items = json_insert(items, '$[#]', ?), last_section = ? " +
      "WHERE day = ? AND slot = ? AND kind = ?"
  )
    .bind(item, section, day, slot, kind)
    .run();

  return { message, threadId: row.thread_id };
}

/** The voting half of postToDigest: the channel floor, with headings. */
async function postToFloor(
  env: Env,
  now: number,
  { kind, section, item }: Topic,
  payload: Record<string, unknown>,
  files: Upload[]
): Promise<{ message: DiscordMessage; threadId: null }> {
  const { day, slot } = digestSlot(now, env.LOCAL_TIME_ZONE);
  const row = await readDigest(env, day, slot, kind);
  const body = row?.last_section === section ? payload : withHeading(payload, section);

  // The half-day's first card opens the block with a header of its own, so
  // the cards that follow read as one set. Best effort: a missing header is
  // only signposting, and the card still goes up.
  if (!row) {
    try {
      // The banner alone when it rendered — it already says "Vote" and the
      // day — and the heading as text when it did not.
      const image = await banner(env, "vote", day, slot, now);
      await postMessage(
        env,
        image
          ? { allowed_mentions: { parse: [] } }
          : { content: `## 🗳️ ${voteTitle(slot, now, env)}`, allowed_mentions: { parse: [] } },
        env.DISCORD_CHANNEL_ID,
        image ? [image] : []
      );
    } catch {
      // The card matters more than its header.
    }
  }

  const message = await postMessage(
    env,
    { allowed_mentions: allowedMentions(env), ...body },
    env.DISCORD_CHANNEL_ID,
    files
  );

  // Only last_section is read back; items is kept for the record.
  await env.DB.prepare(
    "INSERT INTO digests (day, slot, kind, thread_id, starter_message_id, items, shown, last_section, created_at) " +
      "VALUES (?, ?, ?, ?, ?, json_array(?), 1, ?, ?) " +
      "ON CONFLICT (day, slot, kind) DO UPDATE SET " +
      "items = json_insert(items, '$[#]', excluded.last_section), " +
      "shown = shown + 1, last_section = excluded.last_section"
  )
    .bind(day, slot, kind, NO_THREAD, NO_THREAD, item, section, now)
    .run();

  return { message, threadId: null };
}

/**
 * Rewrites the headline of every recent thread whose list has grown since it
 * was last written, so it says what is inside. Once per tick and after each
 * admin post, rather than once per post. Best effort: it is signposting, and
 * whatever it misses the next call catches.
 */
export async function flushDigestHeadlines(env: Env, now: number): Promise<void> {
  const stale = await env.DB.prepare(
    "SELECT * FROM digests WHERE created_at > ? AND kind = 'results' " +
      "AND json_array_length(items) != shown"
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
      await env.DB.prepare(
        "UPDATE digests SET shown = ? WHERE day = ? AND slot = ? AND kind = ?"
      )
        .bind(items.length, row.day, row.slot, row.kind)
        .run();
    } catch {
      // Left for the next call.
    }
  }
}
