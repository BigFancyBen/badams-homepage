#!/usr/bin/env node
/**
 * Schedule arithmetic, checked against the bug that motivated it.
 *
 * On 2026-08-21 a matchup forced up at 06:32 UTC was given a 12-hour stopwatch
 * window closing at 18:32, so it was still open at 15:00 when the cron went to
 * post — and an open matchup blocks posting. The 9am slot was silently
 * skipped. Deriving closes_at from the schedule fixes it; the last block here
 * runs 30 days of ticks from that exact state to prove the cadence recovers.
 *
 * Node >= 22 strips the types from the imported .ts on the fly, so this needs
 * no build step and no test dependency.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dayLabel,
  describeItems,
  digestSlot,
  drinkCadence,
  isPostHour,
  nextPostTime,
  parseHour,
  parsePerSlot,
  parseWeekdays,
  postingWeek,
  postSlotKey,
  weeklySlotDue,
} from "../src/schedule.ts";

const HOUR = 3600e3;
const DAY = 24 * HOUR;

// The live shape: 9am Mountain most days, 5pm on Thursday and Friday, which
// are the days drinks post on. Sunday first.
const MORNING = 15;
const HAPPY = 23;
const WEEK = postingWeek(MORNING, HAPPY, [4, 5]);

let failures = 0;
function check(name, actual, expected) {
  try {
    assert.deepEqual(actual, expected);
    console.log(`  pass  ${name}`);
  } catch {
    failures++;
    console.log(`  FAIL  ${name}`);
    console.log(`        actual   ${JSON.stringify(actual)}`);
    console.log(`        expected ${JSON.stringify(expected)}`);
  }
}

const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
const closesFor = (at) => iso(nextPostTime(WEEK, Date.parse(at)));

console.log("parseHour");
check("an hour", parseHour("15", 9), 15);
check("whitespace is trimmed", parseHour(" 0 ", 9), 0);
check("blank is the fallback, not midnight", parseHour("", 9), 9);
check("undefined is the fallback", parseHour(undefined, 9), 9);
check("out of range is the fallback", parseHour("24", 9), 9);
check("junk is the fallback", parseHour("3pm", 9), 9);

console.log("\nparsePerSlot");
check("the configured batch", parsePerSlot("5"), 5);
check("one is one", parsePerSlot("1"), 1);
check("unset means the old behaviour", parsePerSlot(undefined), 1);
check("empty means the old behaviour", parsePerSlot(""), 1);
check("whitespace is trimmed", parsePerSlot(" 3 "), 3);
check("junk means the old behaviour", parsePerSlot("three"), 1);
check("zero would post nothing, so it does not", parsePerSlot("0"), 1);
check("negatives likewise", parsePerSlot("-2"), 1);
check("a fraction is not a count", parsePerSlot("2.5"), 1);
check("a typo cannot empty the catalog", parsePerSlot("300"), 10);

console.log("\npostingWeek");
check("drink days post at happy hour, the rest in the morning", WEEK, [15, 15, 15, 15, 23, 23, 15]);
check("no drinks is mornings all week", postingWeek(15, 23, []), [15, 15, 15, 15, 15, 15, 15]);
check("Thursday's post is at happy hour", isPostHour(WEEK, Date.parse("2026-09-03T23:00:00Z")), true);
check("and not in the morning", isPostHour(WEEK, Date.parse("2026-09-03T15:00:00Z")), false);
check("Wednesday's is in the morning", isPostHour(WEEK, Date.parse("2026-09-02T15:00:00Z")), true);
check("and not at happy hour", isPostHour(WEEK, Date.parse("2026-09-02T23:00:00Z")), false);
check(
  "a weekly slot fires with its day's post",
  weeklySlotDue(Date.parse("2026-09-04T23:00:00Z"), [5], WEEK),
  true
);
check(
  "and not at the hour it used to have",
  weeklySlotDue(Date.parse("2026-09-03T15:00:00Z"), [4], WEEK),
  false
);
check("an empty weekday list is off", weeklySlotDue(Date.parse("2026-09-02T15:00:00Z"), [], WEEK), false);

console.log("\nnextPostTime");
check(
  "regression: off-hour post closes at the next post, not a window later",
  closesFor("2026-08-21T06:32:53Z"),
  "2026-08-21T23:00:00Z"
);
check("Wednesday's post closes with Thursday's happy hour", closesFor("2026-09-02T15:00:00.4Z"), "2026-09-03T23:00:00Z");
check("Thursday's with Friday's", closesFor("2026-09-03T23:00:00.4Z"), "2026-09-04T23:00:00Z");
check("Friday's with Saturday morning's", closesFor("2026-09-04T23:00:00.4Z"), "2026-09-05T15:00:00Z");
check("Saturday's with Sunday's", closesFor("2026-09-05T15:00:00.4Z"), "2026-09-06T15:00:00Z");
check(
  "a forced post on a Thursday morning closes at that evening's post",
  closesFor("2026-09-03T10:00:00Z"),
  "2026-09-03T23:00:00Z"
);
check("a second before a post", closesFor("2026-09-02T14:59:59Z"), "2026-09-02T15:00:00Z");
check("crosses month end", closesFor("2026-08-31T16:00:00Z"), "2026-09-01T15:00:00Z");
check("crosses year end", closesFor("2026-12-31T23:30:00Z"), "2027-01-01T23:00:00Z");
check(
  "a single daily hour is 24 hours apart",
  iso(nextPostTime(postingWeek(15, 23, []), Date.parse("2026-08-21T15:00:00.5Z"))),
  "2026-08-22T15:00:00Z"
);

console.log("\npostSlotKey");
check("shape", postSlotKey(Date.parse("2026-08-21T15:04:59Z")), "2026-08-21T15");
check(
  "a retry later in the same hour is the same slot",
  postSlotKey(Date.parse("2026-08-21T15:00:00Z")) ===
    postSlotKey(Date.parse("2026-08-21T15:59:59Z")),
  true
);
check(
  "the next hour is a new slot",
  postSlotKey(Date.parse("2026-08-21T15:59:59Z")) ===
    postSlotKey(Date.parse("2026-08-21T16:00:00Z")),
  false
);
check(
  "five matchups posted together are one slot, not five",
  new Set([1, 2, 3, 4, 5].map((i) => postSlotKey(Date.parse("2026-09-02T15:00:00.4Z") + i))).size,
  1
);

// Replay the real cron loop — close, then post, once an hour — starting from
// the state that once skipped a cycle: a matchup forced up at an odd hour.
// Everything closes with the next post, so the hours anything closes on must be
// exactly the hours anything posts on: results and voting arrive together.
console.log("\n30 days of hourly ticks");
const TICKS = 30 * 24;
const START = Date.parse("2026-08-21T07:00:00Z");

const posts = [];
const closes = [];
const slots = new Set();
let closesAt = nextPostTime(WEEK, Date.parse("2026-08-21T06:32:53Z"));
let open = true;

for (let tick = 0; tick < TICKS; tick++) {
  const now = START + tick * HOUR;

  if (open && closesAt <= now) {
    open = false;
    closes.push(now);
  }

  if (!open && isPostHour(WEEK, now)) {
    const slot = postSlotKey(now);
    if (!slots.has(slot)) {
      slots.add(slot);
      posts.push(now);
      closesAt = nextPostTime(WEEK, now);
      open = true;
    }
  }
}

const dayOf = (ms) => iso(ms).slice(0, 10);
// 21 August 2026 is a Friday, so its post is at happy hour.
check("the forced post's slot is handed back at the next post", iso(posts[0]), "2026-08-21T23:00:00Z");
check(
  "every post is on its day's hour",
  posts.filter((p) => new Date(p).getUTCHours() !== WEEK[new Date(p).getUTCDay()]).map(iso),
  []
);
check("one post a day, none skipped", new Set(posts.map(dayOf)).size, posts.length);
check(
  "and every day from the first has one",
  posts.length,
  (Date.parse(dayOf(posts.at(-1))) - Date.parse(dayOf(posts[0]))) / DAY + 1
);
check(
  "every close lands on a post, so results and voting arrive together",
  closes.filter((c) => !posts.includes(c)).map(iso),
  []
);
check(
  "Thursday and Friday post at happy hour",
  [...new Set(posts.filter((p) => [4, 5].includes(new Date(p).getUTCDay())).map((p) => new Date(p).getUTCHours()))],
  [23]
);
check(
  "every other day in the morning",
  [...new Set(posts.filter((p) => ![4, 5].includes(new Date(p).getUTCDay())).map((p) => new Date(p).getUTCHours()))],
  [15]
);

// ── the drink cadence ──────────────────────────────────────────────
// Drinks post on a slot of their own, as often as there is drink to post. The
// rule is a constant sweep — every drink on the board about once a month — so
// most of what follows is that sweep, computed back out of the answer.
console.log("\ndrinkCadence");

// Matchups per weekday, Sunday first; a zero is a day off.
const OFF = [0, 0, 0, 0, 0, 0, 0];
const on = (thu, fri) => [0, 0, 0, 0, thu, fri, 0];
const total = (perDay) => perDay.reduce((a, b) => a + b, 0);
check("nothing to draw from", drinkCadence(0, 0), OFF);
check("one drink cannot make a pair", drinkCadence(1, 1), OFF);
// A matchup never pits someone against himself, so a one-person cellar holds
// no pair at all, however deep it goes.
check("forty drinks, all one person's", drinkCadence(40, 1), OFF);

check("the smallest real pool posts weekly", drinkCadence(2, 2), on(1, 0));
check("eight drinks: Thursday only", drinkCadence(8, 3), on(1, 0));
check("sixteen drinks: one Thursday, one Friday", drinkCadence(16, 4), on(1, 1));
check("twenty-four drinks: Thursday takes the odd one", drinkCadence(24, 5), on(2, 1));
check("thirty-two drinks: two and two", drinkCadence(32, 5), on(2, 2));
check("fifty-two drinks: seven a week", drinkCadence(52, 6), on(4, 3));
check("and it stops there", drinkCadence(400, 9), on(4, 3));

// Drinks post Thursday and Friday and close with the next day's post. No
// catalog size puts a drink post on Sunday (whose result would land Monday) or
// on Monday itself.
const days = new Set();
for (let count = 2; count <= 400; count++) {
  drinkCadence(count, 4).forEach((n, d) => n > 0 && days.add(d));
}
check("only ever Thursday and Friday", [...days].sort(), [4, 5]);

// Monotonic: a bigger catalog never posts less often than a smaller one.
const perWeek = [];
for (let count = 2; count <= 200; count++) perWeek.push(total(drinkCadence(count, 4)));
check(
  "the cadence never goes backwards as the catalog grows",
  perWeek.every((n, i) => i === 0 || n >= perWeek[i - 1]),
  true
);

// The property the ladder exists for: whatever size the catalog is, a sweep of
// it — every drink on the board once, two to a matchup — lands between three
// and five weeks. Only the ends fall outside, and both are the clamp doing its
// job rather than the arithmetic: under eight drinks there is nothing to sweep
// slowly enough, and past fifty-two the week is already at its ceiling of seven.
const sweeps = [];
for (let count = 8; count <= 52; count++) {
  sweeps.push(Math.ceil(count / 2) / total(drinkCadence(count, 4)));
}
check(
  "a sweep of the catalog stays near four weeks at every size",
  sweeps.every((weeks) => weeks >= 3 && weeks <= 5),
  true
);

// Seven entries, each a whole count. A short or fractional array would not fail
// loudly — the slot would quietly run at a cadence nobody chose.
const malformed = [];
for (let count = 2; count <= 200; count++) {
  const perDay = drinkCadence(count, 4);
  if (perDay.length !== 7 || !perDay.every((n) => Number.isInteger(n) && n >= 0)) {
    malformed.push(count);
  }
}
check("one whole count per weekday", malformed, []);


// ── the schedule, as actually configured ───────────────────────────
// One post a day, and every slot names its days and nothing else. A slot with
// an hour or a window of its own is how results used to arrive at a time of
// their own, in a thread of their own. See posting.ts.
console.log("\nthe configured schedule");

const config = readFileSync("wrangler.toml", "utf-8");
const setting = (name) =>
  config.match(new RegExp(`^${name} = "([^"]*)"`, "m"))?.[1] ?? "";

check(
  "no slot has an hour or a window of its own",
  [...config.matchAll(/^([A-Z_]+_(?:HOUR_UTC|WINDOW_HOURS|WRITING_HOURS|VOTING_HOURS)) =/gm)]
    .map((m) => m[1])
    .filter((name) => name !== "POST_HOUR_UTC" && name !== "HAPPY_HOUR_UTC"),
  []
);
check("the morning hour is set", parseHour(setting("POST_HOUR_UTC"), -1), MORNING);
check("the happy hour is set", parseHour(setting("HAPPY_HOUR_UTC"), -1), HAPPY);

const weekly = [
  ["standings", "STANDINGS_WEEKDAY"],
  ["place round", "PLACE_WEEKDAY"],
  ["food round", "FOOD_ROUND_WEEKDAY"],
  ["drink round", "DRINK_ROUND_WEEKDAY"],
  ["placement round", "PLACEMENT_WEEKDAY"],
  ["caption contest", "CAPTION_WEEKDAY"],
];
check(
  "every weekly slot has a day",
  weekly.filter(([, name]) => parseWeekdays(setting(name)).length === 0).map(([slot]) => slot),
  []
);
check("the drink round makes Friday a happy-hour day", parseWeekdays(setting("DRINK_ROUND_WEEKDAY")), [5]);

// The two hours have to fall in different halves of the local day, whether
// daylight saving is on or not, or a happy-hour day's threads would be named
// for the morning.
const DIGEST_ZONE = setting("LOCAL_TIME_ZONE");
for (const date of ["2026-07-01", "2026-12-01"]) {
  check(
    `the two hours split morning and evening on ${date}`,
    [MORNING, HAPPY]
      .map((h) => digestSlot(Date.parse(`${date}T${String(h).padStart(2, "0")}:00:00Z`), DIGEST_ZONE).slot)
      .sort(),
    ["evening", "morning"]
  );
}

// ── what a thread's headline says ─────────────────────────────────
console.log("\nthe digest headline");
check(
  "repeats are counted, first arrival first",
  describeItems(["a result", "a result", "a matchup", "a matchup", "the place round"]),
  "2 results, 2 matchups and the place round."
);
check("one item is capitalised", describeItems(["a drink matchup"]), "A drink matchup.");
check(
  "an unknown repeat is listed once",
  describeItems(["the standings", "the standings"]),
  "The standings."
);
check(
  "a late evening post is still today's thread",
  digestSlot(Date.parse("2026-09-04T04:30:00Z"), "America/Denver"),
  { day: "2026-09-03", slot: "evening" }
);
check(
  "a morning post is today's thread",
  digestSlot(Date.parse("2026-11-30T15:00:00Z"), "America/Denver"),
  { day: "2026-11-30", slot: "morning" }
);

// ── the day a thread is named for ──────────────────────────────────
// The day's voting and results threads are named for the day, in the
// channel's own zone. The morning post is 15:00 UTC and the two agree;
// a forced post late in a Mountain evening is already tomorrow in UTC, and a
// thread named for the wrong day would be the first thing anyone saw.
console.log("\nthe day a thread is named for");
const DENVER = "America/Denver";
check("the morning post", dayLabel(Date.parse("2026-09-03T15:00:00Z"), DENVER), "Thu 3 Sep");
check(
  "a late evening post is still today locally",
  dayLabel(Date.parse("2026-09-04T04:30:00Z"), DENVER),
  "Thu 3 Sep"
);
check("and tomorrow in UTC", dayLabel(Date.parse("2026-09-04T04:30:00Z"), "UTC"), "Fri 4 Sep");
check("an empty zone falls back to UTC", dayLabel(Date.parse("2026-12-25T12:00:00Z"), ""), "Fri 25 Dec");
check(
  "the configured zone is a real one",
  (() => {
    try {
      return dayLabel(Date.now(), setting("LOCAL_TIME_ZONE")).split(" ").length;
    } catch {
      return "invalid";
    }
  })(),
  3
);

console.log(failures === 0 ? "\nAll passed." : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);
