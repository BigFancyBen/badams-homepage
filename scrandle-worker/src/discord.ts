import type { Dish, DiscordMessage, Env } from "./types";

const DISCORD_API = "https://discord.com/api/v10";

/** The colour an open round is edged in, and the one a closed one gets. */
export const ACCENT = 0x81a1c1;
export const WIN = 0xa3be8c;

/**
 * Overridable only so the local harness can point at a mock and exercise the
 * post/close cycle end to end. Unset everywhere except local testing.
 */
function apiBase(env: Env): string {
  return env.DISCORD_API_BASE || DISCORD_API;
}

/** 250ms then 500ms — three tries in under a second. */
const READ_ATTEMPTS = 3;
const READ_RETRY_BASE_MS = 250;

/** How many times a 429 is waited out, and the longest wait worth sitting through. */
const RATE_LIMIT_RETRIES = 2;
const RATE_LIMIT_MAX_WAIT_MS = 5000;
/** Asking on the dot of `retry_after` is sometimes a hair early. */
const RATE_LIMIT_MARGIN_MS = 100;

/** Carries the status, for callers that treat "not now" and "never" differently. */
export class DiscordError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** How long a 429 asks us to wait, or null if it does not say. */
async function rateLimitWait(response: Response): Promise<number | null> {
  // A clone, because the caller reads the body for its error message.
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { retry_after?: unknown } | null;
  const seconds = Number(body?.retry_after ?? response.headers.get("Retry-After") ?? NaN);
  return Number.isFinite(seconds) ? seconds * 1000 + RATE_LIMIT_MARGIN_MS : null;
}

/**
 * Discord's edge drops the odd request with a 5xx — "upstream connect error or
 * disconnect/reset before headers" is its proxy failing to reach the API behind
 * it — and an hourly ingest failed whole on one. A second try a moment later
 * almost always lands.
 *
 * **Reads only, for a 5xx.** A POST whose reply went missing may well have posted, and a
 * retry would post it twice; a GET can be asked again for free. A 4xx is not
 * retried either: a bad token or a missing channel says the same thing on
 * every attempt.
 *
 * A 429 is the exception to both. It says the request was refused, not lost,
 * and when to ask again — so any method can wait that long and be sent again.
 *
 * Each retry is a subrequest. Ingest reads one page a run, so the worst case
 * is two more against a budget that has room for them.
 */
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const attempts = method === "GET" ? READ_ATTEMPTS : 1;

  let limited = 0;
  for (let attempt = 0; ; ) {
    const last = attempt >= attempts - 1;
    try {
      const response = await fetch(url, init);
      if (response.status === 429 && limited < RATE_LIMIT_RETRIES) {
        const wait = await rateLimitWait(response);
        if (wait === null || wait > RATE_LIMIT_MAX_WAIT_MS) return response;
        await response.body?.cancel();
        limited++;
        await new Promise((resolve) => setTimeout(resolve, wait));
        continue;
      }
      if (response.status < 500 || last) return response;
      // Let go of the failed body so the connection can be reused.
      await response.body?.cancel();
    } catch (error) {
      if (last) throw error;
    }
    await new Promise((resolve) =>
      setTimeout(resolve, READ_RETRY_BASE_MS * 2 ** attempt)
    );
    attempt++;
  }
}

async function botFetch(
  env: Env,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const response = await fetchWithRetry(`${apiBase(env)}${path}`, {
    ...init,
    headers: {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
      // A multipart body sets its own Content-Type, boundary and all.
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new DiscordError(
      `Discord ${init.method ?? "GET"} ${path} → ${response.status}: ${detail.slice(0, 300)}`,
      response.status
    );
  }
  return response;
}

/** Oldest-first page of messages after `afterId`. Omit to get the latest. */
export async function fetchMessages(
  env: Env,
  afterId: string | null,
  limit = 100
): Promise<DiscordMessage[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (afterId) query.set("after", afterId);
  const response = await botFetch(
    env,
    `/channels/${env.DISCORD_CHANNEL_ID}/messages?${query}`
  );
  const messages = (await response.json()) as DiscordMessage[];
  // Discord returns newest-first; process oldest-first so the cursor advances cleanly.
  return messages.reverse();
}

/** Page walking backwards through history, for the one-time backfill. */
export async function fetchMessagesBefore(
  env: Env,
  beforeId: string | null,
  limit = 100
): Promise<DiscordMessage[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (beforeId) query.set("before", beforeId);
  const response = await botFetch(
    env,
    `/channels/${env.DISCORD_CHANNEL_ID}/messages?${query}`
  );
  return (await response.json()) as DiscordMessage[];
}

/** A file sent with a message — in practice, a card. */
export interface Upload {
  name: string;
  type: string;
  bytes: ArrayBuffer;
}

/**
 * An embed showing an uploaded file. Discord resolves `attachment://` against
 * the files sent in the same request, so the image is on Discord's own CDN
 * before the message exists — there is no URL left for its proxy to fetch.
 */
export function uploadEmbed(upload: Upload, color: number) {
  return { color, image: { url: `attachment://${upload.name}` } };
}

/**
 * JSON when there is nothing to upload, multipart when there is.
 *
 * With files, `attachments` is written into the payload to match them. On a
 * PATCH that list is also what Discord keeps, so an edit that sends a card
 * replaces whatever card the message had rather than stacking a second one
 * beside it. An edit that sends no files leaves the attachments alone.
 */
function messageBody(payload: unknown, files: Upload[]): BodyInit {
  if (files.length === 0) return JSON.stringify(payload);

  const form = new FormData();
  form.append(
    "payload_json",
    JSON.stringify({
      ...(payload as object),
      attachments: files.map((file, index) => ({ id: index, filename: file.name })),
    })
  );
  files.forEach((file, index) => {
    form.append(
      `files[${index}]`,
      new Blob([file.bytes], { type: file.type }),
      file.name
    );
  });
  return form;
}

/**
 * Posts to the game's channel, or — given a thread id — into one of its
 * threads. A thread is a channel to the API, so the same call serves both; the
 * default is the channel because almost everything still goes there. Only the
 * 9am batch and its results live in threads (see openThread).
 */
export async function postMessage(
  env: Env,
  payload: unknown,
  channelId: string = env.DISCORD_CHANNEL_ID,
  files: Upload[] = []
): Promise<DiscordMessage> {
  const response = await botFetch(env, `/channels/${channelId}/messages`, {
    method: "POST",
    body: messageBody(payload, files),
  });
  return (await response.json()) as DiscordMessage;
}

export async function editMessage(
  env: Env,
  messageId: string,
  payload: unknown,
  channelId: string = env.DISCORD_CHANNEL_ID,
  files: Upload[] = []
): Promise<void> {
  await botFetch(env, `/channels/${channelId}/messages/${messageId}`, {
    method: "PATCH",
    body: messageBody(payload, files),
  });
}

/**
 * The message a thread hangs off, and the thread. Both ids are kept: the
 * thread is where the posts go, and the starter is what has to be deleted if
 * the thread ends up empty.
 */
export interface Thread {
  id: string;
  starterMessageId: string;
}

/** How long a thread stays open with nothing said in it, in minutes. */
export const ARCHIVE_AFTER_THREE_DAYS = 4320;
export const ARCHIVE_AFTER_A_DAY = 1440;

/**
 * Posts a message to the channel and opens a thread under it.
 *
 * Two calls rather than a bare thread: a thread started with no message gets
 * Discord's grey "started a thread" system line, and a message of our own is
 * where the day's headline goes — what the thread holds and when it shuts.
 * The thread takes its name from the day, so the sidebar reads as a calendar.
 *
 * `archiveAfter` is Discord's idle timer, measured from the last *message* —
 * button clicks and edits do not count. A thread that has to be edited a day
 * after its last post needs more than a day on it, which is why the cooking
 * batch asks for three.
 */
export async function openThread(
  env: Env,
  starter: unknown,
  name: string,
  archiveAfter: number,
  files: Upload[] = []
): Promise<Thread> {
  const message = await postMessage(env, starter, env.DISCORD_CHANNEL_ID, files);
  const response = await botFetch(
    env,
    `/channels/${env.DISCORD_CHANNEL_ID}/messages/${message.id}/threads`,
    {
      method: "POST",
      body: JSON.stringify({
        name: name.slice(0, 100),
        auto_archive_duration: archiveAfter,
      }),
    }
  );
  const thread = (await response.json()) as { id: string };
  return { id: thread.id, starterMessageId: message.id };
}

/**
 * Takes down a thread that never got anything posted in it, and the message
 * it hung off. Best effort: this only runs on a path where Discord has already
 * refused something, and a cleanup that throws would bury the error that
 * matters under one that does not.
 */
export async function discardThread(env: Env, thread: Thread): Promise<void> {
  try {
    await botFetch(env, `/channels/${thread.id}`, { method: "DELETE" });
    await botFetch(
      env,
      `/channels/${env.DISCORD_CHANNEL_ID}/messages/${thread.starterMessageId}`,
      { method: "DELETE" }
    );
  } catch {
    // Left for a human. The log line the caller writes names the failure.
  }
}

/**
 * Edits the reply already showing for an earlier interaction.
 *
 * The only way to change an ephemeral message. It has no channel of its own —
 * only the person who clicked can see it — so the bot token and a message id
 * are no use here; the interaction's own token is the address, and Discord
 * honours it for fifteen minutes and then forgets the whole thing.
 *
 * Answers false rather than throwing. Every way this fails is a way somebody
 * ends up with no reply at all if it is treated as fatal — the token aged out,
 * they dismissed the message, Discord had a moment — and the caller's answer
 * to all three is the same: send a fresh one instead.
 */
export async function editInteractionReply(
  env: Env,
  applicationId: string,
  token: string,
  payload: unknown
): Promise<boolean> {
  try {
    const response = await fetch(
      `${apiBase(env)}/webhooks/${applicationId}/${token}/messages/@original`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Only ever allow the Tasters role to be pinged. A dish caption containing
 * `@everyone` gets carried into our own message text otherwise.
 *
 * `replied_user` is here for the result posts, which reply to the round they
 * are the result of. Discord treats a reply as a mention of the author it
 * replies to, and every one of those is the bot replying to itself — harmless,
 * but it puts a mention chip on a message that has no business carrying one.
 */
export function allowedMentions(env: Env) {
  return env.TASTER_ROLE_ID
    ? { parse: [], roles: [env.TASTER_ROLE_ID], replied_user: false }
    : { parse: [], replied_user: false };
}

/**
 * Jump link to any message in the game's channel, or in one of its threads.
 * A link into a thread has to name the thread, not its parent — Discord does
 * not resolve a message through the channel it is nested under.
 */
export function messageUrl(
  env: Env,
  messageId: string,
  channelId: string = env.DISCORD_CHANNEL_ID
): string {
  return `https://discord.com/channels/${env.DISCORD_GUILD_ID}/${channelId}/${messageId}`;
}

/**
 * Posts a message as a reply to another one. Spread into a postMessage payload.
 *
 * The result of a round replies to the card it is the result of, which is how
 * the two stay tied together once they are separate messages: Discord draws the
 * quoted line above the reply and makes it a jump link, so the way back up to
 * the photographs costs nothing to build and nothing to maintain.
 *
 * `fail_if_not_exists` is off because a deleted card must not take the result
 * down with it — without it Discord rejects the whole post.
 */
export function replyTo(messageId: string | null | undefined) {
  return messageId
    ? { message_reference: { message_id: messageId, fail_if_not_exists: false } }
    : {};
}

/**
 * Jump link to the message a dish came from, so people can read the original
 * context. Note this also reveals the poster — anyone who clicks sees who
 * cooked it.
 */
export function sourceLink(env: Env, dish: Dish, label: string): string {
  return `[${label}](${messageUrl(env, dish.discord_message_id)})`;
}

/**
 * Usernames end up in message text, and Discord reads markdown in that. A name
 * with an underscore either side is a real thing people have, and it would
 * otherwise render as italics with the underscores eaten.
 */
export function escapeMarkdown(text: string): string {
  return text.replace(/([*_~`|\\])/g, "\\$1");
}

/**
 * Discord's cap is 4096; the slack is for the "and N more" line and for the
 * fact that a description over the limit fails the whole edit, which would
 * take the result card down with it.
 */
const MAX_LOG_LENGTH = 3800;

/**
 * Who voted for what, as a second embed under the result card.
 *
 * It rides on the result post rather than getting one of its own — an embed
 * below the card, so the card stays the headline and the argument is one scroll
 * under it. The close already sends that message; the log costs nothing extra.
 *
 * This is a deliberate reversal of the secrecy the vote buttons were chosen
 * for. That was about the tally being invisible *while a round runs*, so
 * nobody can bandwagon — closing the round ends the reason for it, and who
 * voted for what is the part people actually want to argue about.
 */
export function ballotEmbed(title: string, lines: string[]) {
  const kept: string[] = [];
  let length = 0;

  for (const line of lines) {
    if (length + line.length + 1 > MAX_LOG_LENGTH) break;
    kept.push(line);
    length += line.length + 1;
  }

  const dropped = lines.length - kept.length;
  if (dropped > 0) kept.push(`…and ${dropped} more.`);

  return { color: WIN, title, description: kept.join("\n") };
}

export async function logToDiscord(env: Env, message: string): Promise<void> {
  if (!env.DISCORD_LOG_WEBHOOK_URL) return;
  try {
    await fetch(env.DISCORD_LOG_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: message.slice(0, 1900),
        allowed_mentions: { parse: [] },
      }),
    });
  } catch {
    // Logging must never take the tick down with it.
  }
}
