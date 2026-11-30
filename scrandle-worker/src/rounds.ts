import {
  ACCENT,
  WIN,
  allowedMentions,
  ballotEmbed,
  editMessage,
  escapeMarkdown,
  logToDiscord,
  messageUrl,
  sourceLink,
  uploadEmbed,
  type Upload,
} from "./discord";
import { postToDigest, roundTopic, TOPICS } from "./digest";
import {
  getDueRounds,
  getOpenMatchups,
  getOpenRounds,
  heldDishIds,
  getRound,
  getRoundBallots,
  getRoundByMessage,
  getRoundEntries,
  getState,
  playerName,
  setState,
} from "./db";
import { scoreRanking, type RankingResult } from "./elo";
import {
  ballotImageUrl,
  ballotResultImageUrl,
  cardName,
  dishFocus,
  dishUrl,
  renderCard,
} from "./images";
import { kindLabel } from "./kinds";
import {
  BALLOT_MIN,
  pickBallot,
  pickOpponentFor,
  pickPlacement,
  pickThemedBallot,
  type Category,
} from "./matchmaking";
import { postDrawnPair } from "./matchups";
import { parseWeekdays, postSlotKey, weeklySlotDue } from "./schedule";
import type { Dish, Env, Round, RoundDish } from "./types";

const HOUR = 60 * 60 * 1000;

/**
 * A ranking round.
 *
 * Five photographs on one card, and each voter clicks them in the order they
 * like them — first click is their favourite. It replaced the place-vs-place
 * pair because a pair asks the wrong question of places: two holiday snaps
 * side by side is a coin toss, while five in an order is a real opinion and
 * gets four times the information out of the same click.
 *
 * A ballot does not have to be finished. Click one and wander off and that is
 * a valid vote — see scoreRanking for why a partial ballot still says
 * something about every pair it touches. That is deliberate: a round that
 * demanded five clicks from everybody would collect fewer opinions than the
 * one-click matchup it replaced, not more.
 */

/**
 * What to call a card that is not all one thing. A themed round names its kind
 * — "rank the pasta" — and falls back to this when the catalog could not fill
 * a card with any single kind.
 */
const MIXED_LABEL: Record<string, string> = {
  place: "the places",
  food: "the plates",
  drink: "the drinks",
};

/**
 * How a round is announced, on the card and in the message above it.
 *
 * Read off the entries rather than stored on the round: the kind lives on the
 * photographs, they either all share one or they do not, and a column saying
 * so is a second copy that a re-draw or a repair could disagree with. Place
 * rounds land here too — every place has a null kind, which is one shared
 * value and correctly reads as "no theme".
 */
function roundLabel(category: string, entries: RoundDish[]): string {
  const kinds = new Set(entries.map((entry) => entry.kind));
  const shared = kinds.size === 1 ? entries[0].kind : null;
  return kindLabel(shared, MIXED_LABEL[category] ?? "them");
}

/** Position labels, for the result card. Beyond five it falls back to "6th". */
const ORDINALS = ["1st", "2nd", "3rd", "4th", "5th"];

function ordinal(index: number): string {
  return ORDINALS[index] ?? `${index + 1}th`;
}

/**
 * One row of numbered buttons, plus a way out. Five is the most Discord will
 * put in an action row, which is also the most photographs worth ranking in
 * one go — the card has to stay readable on a phone.
 */
function ballotButtons(roundId: number, entries: RoundDish[]) {
  return [
    {
      type: 1,
      components: entries.map((entry) => ({
        type: 2,
        style: 2,
        label: String(entry.slot),
        custom_id: `b:${roundId}:${entry.slot}`,
      })),
    },
    {
      type: 1,
      components: [
        { type: 2, style: 2, label: "Start over", custom_id: `bx:${roundId}` },
      ],
    },
  ];
}

/**
 * Creates the row and its entries, renders the card against the round id,
 * posts it, and records the message. Mirrors createAndPost on the pair side,
 * including the reason the row has to exist before the post: the id goes in
 * the image URL, and a failed post would otherwise strand an open round.
 */
async function createAndPost(
  env: Env,
  category: Category,
  dishes: { id: number }[],
  now: number,
  closesAt: number,
  opener: string
): Promise<void> {
  const inserted = await env.DB.prepare(
    "INSERT INTO rounds (category, created_at, closes_at) VALUES (?, ?, ?) " +
      "RETURNING id"
  )
    .bind(category, now, closesAt)
    .first<{ id: number }>();

  if (!inserted) throw new Error("Failed to create round row");
  const roundId = inserted.id;

  await env.DB.batch(
    dishes.map((dish, index) =>
      env.DB.prepare(
        "INSERT INTO round_entries (round_id, dish_id, slot, elo_before, rd_before) " +
          "VALUES (?, ?, ?, (SELECT elo FROM dishes WHERE id = ?), " +
          "(SELECT rd FROM dishes WHERE id = ?))"
      ).bind(roundId, dish.id, index + 1, dish.id, dish.id)
    )
  );

  const entries = await getRoundEntries(env, roundId);
  // Named after the draw rather than the slot: a food round is "the pasta" on
  // a week the draw found five, and "the plates" on a week it did not.
  const label = roundLabel(category, entries);

  const image = await renderCard(cardName("ballot", roundId), (attempt) =>
    ballotImageUrl(env, roundId, entries, `Rank ${label}`, attempt)
  );

  if (!image) {
    await logToDiscord(
      env,
      `Round #${roundId} posted without a card — the render never came back. ` +
        `Retry it with /admin/repair-card?round=${roundId}.`
    );
  }

  try {
    const links = entries
      .map((entry) => sourceLink(env, entry, `#${entry.slot}`))
      .join(" · ");

    // What the thread's headline calls it: "the place round", "the food
    // round", "the placement round".
    const item =
      opener === "Placement round" ? "the placement round" : `the ${category} round`;
    const name =
      opener === "Placement round"
        ? "Placement round"
        : `${category.charAt(0).toUpperCase()}${category.slice(1)} round`;

    const { message, threadId } = await postToDigest(
      env,
      now,
      roundTopic(name, item),
      {
        content:
          `${opener} — rank ${label}. ` +
          `Click them best first; you can stop whenever.\n${links}`,
        embeds: image ? [uploadEmbed(image, ACCENT)] : [],
        components: ballotButtons(roundId, entries),
      },
      image ? [image] : []
    );

    await env.DB.prepare("UPDATE rounds SET message_id = ?, thread_id = ? WHERE id = ?")
      .bind(message.id, threadId, roundId)
      .run();
  } catch (error) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM round_entries WHERE round_id = ?").bind(roundId),
      env.DB.prepare("DELETE FROM rounds WHERE id = ?").bind(roundId),
    ]);
    throw error;
  }
}

interface RoundSchedule {
  /** The one category the card is drawn from. A round never mixes them. */
  category: Category;
  /** Weekdays it fires on, 0 = Sunday. Empty disables the slot. */
  weekdays: number[];
  hourUtc: number;
  size: number;
  windowHours: number;
  /** State key for the once-per-slot guard. Each round keeps its own. */
  slotState: string;
  /** The words before the dash: "Bonus round — rank the places." */
  opener: string;
  /**
   * Whether to build the card around a single kind. Places have no kinds, so
   * theming one is a query that can only ever come back empty; food and drink
   * do, and five unrelated plates is the card theming exists to prevent.
   */
  themed: boolean;
}

/**
 * A weekly ranking round.
 *
 * Runs on the weekdays listed in its own var at its own hour, keeps its own
 * slot key so it never claims the food schedule's hour, and takes a flat
 * window rather than closing on a posting hour — it is not part of the food
 * cadence and must not hand its slot to it.
 *
 * It overlaps whatever is open, like every other bonus. What it does not
 * overlap is the photographs: everything already live is kept out of the draw,
 * so a plate cannot be in a matchup and on a ballot at the same time.
 */
async function postRoundIfDue(
  env: Env,
  now: number,
  schedule: RoundSchedule,
  force: boolean
): Promise<boolean> {
  if (!force) {
    if (!weeklySlotDue(now, schedule)) return false;

    // One per named slot, so an hourly retry cannot double-post.
    if ((await getState(env, schedule.slotState)) === postSlotKey(now)) {
      return false;
    }
  }

  // Whatever is live keeps its photographs to itself — the open pair matchups,
  // any round that has not closed yet, and a running caption contest.
  const live: number[] = await heldDishIds(env);
  for (const matchup of await getOpenMatchups(env)) {
    live.push(matchup.dish_a_id, matchup.dish_b_id);
  }

  const draw = schedule.themed
    ? await pickThemedBallot(env, {
        size: schedule.size,
        categories: [schedule.category],
        exclude: live,
      })
    : await pickBallot(env, {
        size: schedule.size,
        categories: [schedule.category],
        exclude: live,
      }).then((dishes) => (dishes ? { kind: null, dishes } : null));

  // Too few in the catalog, or too many of them one person's.
  if (!draw) return false;

  await createAndPost(
    env,
    schedule.category,
    draw.dishes,
    now,
    now + schedule.windowHours * HOUR,
    schedule.opener
  );

  await setState(env, schedule.slotState, postSlotKey(now));

  return true;
}

/**
 * The weekly place round. Places are drawn nowhere else — the everyday matchup
 * filters them out — and they are the one pool with no kinds to theme on: a
 * beach, a bar and a mountain do not sort into buckets anybody would want five
 * of. So this one stays the mixed five it has always been.
 */
export function postPlaceRoundIfDue(
  env: Env,
  now: number,
  { force = false }: { force?: boolean } = {}
): Promise<boolean> {
  return postRoundIfDue(
    env,
    now,
    {
      category: "place",
      weekdays: parseWeekdays(env.PLACE_WEEKDAY),
      hourUtc: Number(env.PLACE_HOUR_UTC || "18"),
      size: Number(env.PLACE_BALLOT_SIZE || "5"),
      windowHours: Number(env.PLACE_WINDOW_HOURS || "24"),
      slotState: "last_place_slot",
      opener: "Bonus round",
      themed: false,
    },
    force
  );
}

/**
 * The weekly plate round: five of one thing, ranked.
 *
 * The everyday matchup asks which of two plates is better, and that is a fair
 * question because a pair can be drawn to be comparable. Five cannot — an
 * ungrouped draw hands back a lasagne, a fry-up, a cheeseboard, a taco and a
 * bowl of ramen, and what people rank is which meal they fancy. So this round
 * groups on the kind the classifier wrote: five pastas, five steaks, five
 * burgers.
 *
 * It falls back to a mixed five when no kind can fill a card, rather than
 * skipping the week. A slot that fires only once the catalog is deep enough is
 * a weekly post that does not appear for months.
 *
 * Unlike the place and person rounds, this one counts twice over: food is what
 * chef standings are averaged from, so a plate that wins here moves its cook
 * up the table exactly as a matchup win would.
 */
export function postFoodRoundIfDue(
  env: Env,
  now: number,
  { force = false }: { force?: boolean } = {}
): Promise<boolean> {
  return postRoundIfDue(
    env,
    now,
    {
      category: "food",
      weekdays: parseWeekdays(env.FOOD_ROUND_WEEKDAY),
      hourUtc: Number(env.FOOD_ROUND_HOUR_UTC || "18"),
      size: Number(env.FOOD_ROUND_BALLOT_SIZE || "5"),
      windowHours: Number(env.FOOD_ROUND_WINDOW_HOURS || "24"),
      slotState: "last_food_round_slot",
      opener: "The weekly five",
      themed: true,
    },
    force
  );
}

/**
 * The same round for drink — five beers, five cocktails, five coffees.
 *
 * It shares the drink pool with the happy-hour matchup and coordinates with it
 * no further than the live-photograph exclusion, which is enough: the pair
 * draw cannot reach anything sitting on an open ballot, and both run the same
 * rotation, so a drink that appears here goes to the back of the queue for the
 * other. On a thin catalog this simply comes back empty and the slot passes.
 */
export function postDrinkRoundIfDue(
  env: Env,
  now: number,
  { force = false }: { force?: boolean } = {}
): Promise<boolean> {
  return postRoundIfDue(
    env,
    now,
    {
      category: "drink",
      weekdays: parseWeekdays(env.DRINK_ROUND_WEEKDAY),
      hourUtc: Number(env.DRINK_ROUND_HOUR_UTC || "22"),
      size: Number(env.DRINK_ROUND_BALLOT_SIZE || "5"),
      windowHours: Number(env.DRINK_ROUND_WINDOW_HOURS || "24"),
      slotState: "last_drink_round_slot",
      opener: "The weekly five",
      themed: true,
    },
    force
  );
}

/**
 * The placement round: the week's new cooking, ranked so it arrives with a
 * rating instead of the opening one.
 *
 * Its own function rather than another `RoundSchedule`, because the schedule
 * is the only thing it shares with the other three. Those draw a category — or
 * a kind inside one — from the whole catalog; this draws on recency and on
 * never having played, which is a different question and has a different
 * answer when the week comes up thin.
 *
 * The everyday rotation does put unplayed photographs first, and that is not
 * the same thing as putting *new* ones first. 539 of the 577 have never played
 * and the pick among them is random, so something posted on Tuesday joins the
 * back of a queue about three months deep. The fresh slot fires on one primary
 * in four and helps, but it draws one photograph at a time; this draws the
 * week.
 *
 * The deviation is what makes it worth a slot of its own. Five newcomers at
 * their widest deviation judged against each other is a card that can separate
 * them by 500 rating points, where the same card on settled ratings moves them
 * 73. Under the fixed K this replaced it was worth twelve points a head and
 * everything stayed at 1500.
 *
 * Deliberately unthemed. A themed round waits for five of one kind and falls
 * back to a mixed card when it cannot find them; the point here is to seed
 * *this week*, and what was cooked this week is whatever was cooked this week.
 */
export async function postPlacementRoundIfDue(
  env: Env,
  now: number,
  { force = false }: { force?: boolean } = {}
): Promise<boolean> {
  if (!force) {
    const due = weeklySlotDue(now, {
      weekdays: parseWeekdays(env.PLACEMENT_WEEKDAY),
      hourUtc: Number(env.PLACEMENT_HOUR_UTC || "19"),
    });
    if (!due) return false;

    // One per named slot, so an hourly retry cannot double-post.
    if ((await getState(env, "last_placement_slot")) === postSlotKey(now)) {
      return false;
    }
  }

  // Whatever is live keeps its photographs to itself — the open pair matchups,
  // any round that has not closed yet, and a running caption contest.
  const live: number[] = await heldDishIds(env);
  for (const matchup of await getOpenMatchups(env)) {
    live.push(matchup.dish_a_id, matchup.dish_b_id);
  }

  const fresh = await pickPlacement(env, {
    size: Number(env.PLACEMENT_BALLOT_SIZE || "5"),
    days: Number(env.PLACEMENT_RECENT_DAYS || "14"),
    exclude: live,
    now,
  });
  // Nothing new this week, or whatever is live already holds it.
  if (fresh.length === 0) return false;

  const closesAt = now + Number(env.PLACEMENT_WINDOW_HOURS || "24") * HOUR;

  // Three is the fewest that is a ranking rather than a matchup wearing an
  // unfamiliar card. Below it there is still a question worth asking, so a
  // quiet week gets a pair rather than nothing — and a quiet week is the
  // normal case here, not the edge one.
  const posted =
    fresh.length >= BALLOT_MIN
      ? await postPlacementCard(env, fresh, now, closesAt)
      : await postPlacementPair(env, fresh, now, closesAt, live);

  // Only a slot that actually posted is a slot used. A week whose single new
  // photograph had no legal opponent should be tried again on the next tick,
  // not written off for the day.
  if (posted) await setState(env, "last_placement_slot", postSlotKey(now));

  return posted;
}

async function postPlacementCard(
  env: Env,
  fresh: Dish[],
  now: number,
  closesAt: number
): Promise<boolean> {
  await createAndPost(env, "food", fresh, now, closesAt, "Placement round");
  return true;
}

/**
 * Too few new photographs for a card. Two from different people is a matchup
 * on its own terms; anything else — one photograph, or two from one kitchen,
 * which never meet — goes up against the catalog instead.
 *
 * The second case is the one that earns its keep. A single new photograph
 * would otherwise wait on the fresh slot to notice it, and that fires once
 * every four matchups and picks at random from a fortnight's worth.
 */
async function postPlacementPair(
  env: Env,
  fresh: Dish[],
  now: number,
  closesAt: number,
  live: number[]
): Promise<boolean> {
  const [first, second] = fresh;

  if (second && first.poster_discord_id !== second.poster_discord_id) {
    // Already shuffled by the draw, so neither side is the newer by position.
    await postDrawnPair(
      env,
      { a: first, b: second },
      now,
      closesAt,
      "Placement — the week's new cooking, head to head."
    );
    return true;
  }

  const opponent = await pickOpponentFor(env, first, live);
  // No legal opponent: everything in the category is this person's, or already
  // live, or paired with this photograph too recently.
  if (!opponent) return false;

  await postDrawnPair(
    env,
    Math.random() < 0.5 ? { a: first, b: opponent } : { a: opponent, b: first },
    now,
    closesAt,
    "Placement — something new against the catalog."
  );
  return true;
}

/**
 * Each photograph's label on the result card, by dish id.
 *
 * Everything under the card names photographs by where they finished rather
 * than by the number they were voted on under. The card re-sorts them, so a
 * ballot slot points at nothing on it — "#3" is whichever tile was third on a
 * card that is now a reply further up the channel.
 */
function placeLabels(results: RankingResult[]): Map<number, string> {
  return new Map(results.map((result, index) => [result.id, ordinal(index)]));
}

/** The ballot log: everyone's order, in the order they started ranking. */
function ballotLines(
  ballots: { name: string; dishIds: number[] }[],
  placeOf: Map<number, string>
): string[] {
  return ballots.map((ballot) => {
    const order = ballot.dishIds
      .map((id) => placeOf.get(id) ?? "?")
      .join(" › ");
    return `**${escapeMarkdown(ballot.name)}** ${order}`;
  });
}

async function closeOne(env: Env, round: Round, now: number): Promise<void> {
  const entries = await getRoundEntries(env, round.id);
  if (entries.length === 0) throw new Error(`Round ${round.id} has no entries`);

  const ballots = await getRoundBallots(env, round.id);

  // A round nobody ranked is not a round played, for the same reason an
  // unvoted matchup is not: it would burn every photograph's unplayed status
  // and skew the rotation with no rating information to show for it. It gets
  // no result post either — there is nothing to reveal, and a new message to
  // say so would be louder than anything the round managed while it was open.
  if (ballots.length === 0) {
    await env.DB.prepare(
      "UPDATE rounds SET status = 'closed', closed_at = ? WHERE id = ?"
    )
      .bind(now, round.id)
      .run();

    if (round.message_id) {
      await editMessage(
        env,
        round.message_id,
        {
          content: `**Round #${round.id} — closed.** Nobody ranked them.`,
          components: [],
          allowed_mentions: allowedMentions(env),
        },
        round.thread_id ?? undefined
      );
    }
    return;
  }

  const results = scoreRanking(
    entries.map((entry) => ({ id: entry.id, elo: entry.elo, rd: entry.rd })),
    ballots.map((ballot) => ballot.dishIds)
  );

  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const statements = [
    env.DB.prepare(
      "UPDATE rounds SET status = 'closed', closed_at = ? WHERE id = ?"
    ).bind(now, round.id),
  ];

  for (const result of results) {
    const entry = byId.get(result.id);
    if (!entry) continue;
    const after = entry.elo + result.delta;

    statements.push(
      env.DB.prepare(
        "UPDATE dishes SET elo = ?, rd = ?, matches_played = matches_played + 1 " +
          "WHERE id = ?"
      ).bind(after, result.rd, result.id),
      env.DB.prepare(
        "UPDATE round_entries SET elo_before = ?, elo_after = ?, rd_before = ?, " +
          "rd_after = ?, wins = ?, firsts = ? WHERE round_id = ? AND dish_id = ?"
      ).bind(
        entry.elo,
        after,
        entry.rd,
        result.rd,
        result.wins,
        result.firsts,
        round.id,
        result.id
      )
    );
  }

  // One round played, not four. The rotation counts rounds; the four
  // comparisons a photograph appears in are a scoring detail, not four turns
  // on the board.
  await env.DB.batch(statements);

  const image = await renderResultCard(env, round, entries, results, ballots.length);

  if (!image) {
    await logToDiscord(
      env,
      `Round #${round.id} closed without a result card — the render never ` +
        `came back. Retry it with /admin/repair-card?round=${round.id}.`
    );
  }

  // Who posted each photograph, in finishing order — the same order, and the
  // same labels, as the tiles on the card above it.
  const placeOf = placeLabels(results);
  const credits: string[] = [];
  let chef: string | null = null;
  for (const result of results) {
    const entry = byId.get(result.id);
    if (!entry) continue;
    const name = await playerName(env, entry.poster_discord_id);
    chef ??= name;
    credits.push(
      `${sourceLink(env, entry, placeOf.get(entry.id) ?? "?")} ${escapeMarkdown(name)}`
    );
  }

  const log = ballotEmbed(
    "How everyone ranked them",
    ballotLines(ballots, placeOf)
  );

  const count = ballots.length;

  // A message of its own rather than an edit to the ballot, for the reason
  // spelled out over postResult in matchups.ts: a day-old card is a day of
  // channel traffic above the fold, and Discord shows nothing for an edit.
  // Into today's thread, with a link back up to the ballot in yesterday's —
  // a reply cannot cross from one thread to another.
  const back = round.message_id
    ? ` [Back to the ballot.](${messageUrl(env, round.message_id, round.thread_id ?? undefined)})`
    : "";
  const { message: result, threadId: resultThreadId } = await postToDigest(
    env,
    now,
    TOPICS.roundResult,
    {
      content:
        `**Round #${round.id} — the result.** ` +
        `${chef ? `**${escapeMarkdown(chef)}** takes it.` : "It is decided."}\n` +
        `${count} ${count === 1 ? "ballot" : "ballots"}.${back}\n` +
        credits.join(" · "),
      embeds: image ? [uploadEmbed(image, WIN), log] : [log],
    },
    image ? [image] : []
  );

  await env.DB.prepare(
    "UPDATE rounds SET result_message_id = ?, result_thread_id = ? WHERE id = ?"
  )
    .bind(result.id, resultThreadId, round.id)
    .run();

  if (round.message_id) {
    // Content and components only, so the ballot card stays under the pointer.
    await editMessage(
      env,
      round.message_id,
      {
        content:
          `**Round #${round.id} — closed.** ` +
          `[The result is in.](${messageUrl(env, result.id, resultThreadId ?? undefined)})`,
        components: [],
        allowed_mentions: allowedMentions(env),
      },
      round.thread_id ?? undefined
    );
  }
}

/** Shared by the close path and the repair, so both draw the same card. */
function renderResultCard(
  env: Env,
  round: Round,
  entries: RoundDish[],
  results: RankingResult[],
  ballots: number
): Promise<Upload | null> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const rows = results.flatMap((result, index) => {
    const entry = byId.get(result.id);
    if (!entry) return [];
    return [
      {
        u: dishUrl(env, entry),
        t: entry.name ?? "",
        p: ordinal(index),
        d: Math.round(result.delta),
        f: dishFocus(entry),
      },
    ];
  });

  return renderCard(cardName("ballot-result", round.id), (attempt) =>
    ballotResultImageUrl(env, round.id, rows, ballots, attempt)
  );
}

export async function closeDueRounds(
  env: Env,
  now: number,
  { force = false }: { force?: boolean } = {}
): Promise<number> {
  const due = force ? await getOpenRounds(env) : await getDueRounds(env, now);
  for (const round of due) {
    await closeOne(env, round, now);
  }
  return due.length;
}

/**
 * Re-renders a round's card and uploads it onto the message. Same reasoning as
 * repairCard on the pair side. And, as there, a closed round is repaired on
 * its result post rather than on the ballot — they are two messages now.
 *
 * A closed round gets its ballot log rebuilt alongside the card. A PATCH
 * replaces the embeds it names wholesale, so sending only the image would
 * quietly delete the log.
 */
export async function repairRoundCard(
  env: Env,
  target: { roundId?: number; messageId?: string }
): Promise<{
  repaired: boolean;
  round?: number;
  reason?: string;
}> {
  const round = target.messageId
    ? await getRoundByMessage(env, target.messageId)
    : await getRound(env, target.roundId ?? 0);
  if (!round) return { repaired: false, reason: "no such round" };
  if (!round.message_id) {
    return { repaired: false, reason: "that round was never posted" };
  }

  const entries = await getRoundEntries(env, round.id);
  if (entries.length === 0) {
    return { repaired: false, reason: "round has no entries" };
  }

  const open = round.status === "open";

  if (open) {
    const image = await renderCard(
      cardName("ballot", round.id),
      (attempt) =>
        ballotImageUrl(
          env,
          round.id,
          entries,
          `Rank ${roundLabel(round.category, entries)}`,
          attempt
        )
    );
    if (!image) {
      return {
        repaired: false,
        round: round.id,
        reason: "the card still will not render",
      };
    }
    await editMessage(
      env,
      round.message_id,
      { embeds: [uploadEmbed(image, ACCENT)] },
      round.thread_id ?? undefined,
      [image]
    );
    return { repaired: true, round: round.id };
  }

  const ballots = await getRoundBallots(env, round.id);

  // Read back what the close recorded rather than scoring the round again.
  // Re-scoring would run against the ratings the round already produced, and
  // a repair is meant to redraw a card, not to restate the result.
  const results: RankingResult[] = entries
    .map((entry) => ({
      id: entry.id,
      delta: (entry.elo_after ?? 0) - (entry.elo_before ?? 0),
      rd: entry.rd_after ?? entry.rd,
      wins: entry.wins ?? 0,
      firsts: entry.firsts ?? 0,
    }))
    .sort((x, y) => y.wins - x.wins || y.firsts - x.firsts || x.id - y.id);

  const image = await renderResultCard(
    env,
    round,
    entries,
    results,
    ballots.length
  );
  if (!image) {
    return {
      repaired: false,
      round: round.id,
      reason: "the card still will not render",
    };
  }

  // Rounds closed before the reveal got a post of its own still carry their
  // result card on the ballot message. The thread goes with whichever it is.
  await editMessage(
    env,
    round.result_message_id ?? round.message_id,
    {
      embeds: [
        uploadEmbed(image, WIN),
        ballotEmbed(
          "How everyone ranked them",
          ballotLines(ballots, placeLabels(results))
        ),
      ],
    },
    (round.result_message_id ? round.result_thread_id : round.thread_id) ??
      undefined,
    [image]
  );

  return { repaired: true, round: round.id };
}
