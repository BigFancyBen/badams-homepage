import { drinkPool } from "./db";
import {
  drinkCadence,
  isPostHour,
  nextPostTime,
  parseHour,
  parseWeekdays,
  postingWeek,
} from "./schedule";
import type { Env } from "./types";

/**
 * When the day's post goes up, for everything that posts or closes on it.
 *
 * Every slot used to carry its own hour and its own vote window, and the
 * channel got whatever that added up to: two posting times a day, a thread
 * for each half, and results arriving whenever a window happened to run out.
 * Now there is one post a day, a results thread and a voting thread together,
 * at the morning hour or — on a day with drinks — at happy hour. The schedule
 * arithmetic is in schedule.ts; this is the part that has to ask the database,
 * because which days have drinks depends on how many drinks there are.
 */

/** The everyday post. 15:00 UTC is 9am Mountain while MDT is in effect. */
function morningHour(env: Env): number {
  return parseHour(env.POST_HOUR_UTC, 15);
}

/** The post on a day with drinks. 23:00 UTC is 5pm Mountain under MDT. */
function happyHour(env: Env): number {
  return parseHour(env.HAPPY_HOUR_UTC, 23);
}

/**
 * Drink matchups per weekday, indexed 0 = Sunday. "auto" (or blank) sizes the
 * week from the catalog — see drinkCadence; an explicit list is one matchup on
 * each listed day; -1 is none at all.
 */
export async function drinkMatchupsPerDay(env: Env): Promise<number[]> {
  const configured = (env.DRINK_WEEKDAY ?? "auto").trim();
  if (configured === "" || configured === "auto") {
    const pool = await drinkPool(env);
    return drinkCadence(pool.count, pool.posters);
  }
  const days = parseWeekdays(configured);
  return [0, 1, 2, 3, 4, 5, 6].map((day) => (days.includes(day) ? 1 : 0));
}

/**
 * The week's post hours, worked out once per tick.
 *
 * A tick asks this from a dozen places — every slot's gate and every close
 * time — and each answer costs a count of the drink catalog. Keyed on the
 * tick's own timestamp, so nothing carries over from one run to the next even
 * when the isolate does.
 */
let memo: { now: number; week: Promise<number[]> } | null = null;

export function postingHours(env: Env, now: number): Promise<number[]> {
  if (memo?.now === now) return memo.week;

  const week = (async () => {
    const drinkDays = new Set<number>();
    (await drinkMatchupsPerDay(env)).forEach((n, day) => {
      if (n > 0) drinkDays.add(day);
    });
    for (const day of parseWeekdays(env.DRINK_ROUND_WEEKDAY)) drinkDays.add(day);
    return postingWeek(morningHour(env), happyHour(env), [...drinkDays]);
  })();

  memo = { now, week };
  // A failed count is not an answer to hand the next caller in the same tick.
  week.catch(() => {
    if (memo?.week === week) memo = null;
  });
  return week;
}

/**
 * Whether this tick is the day's post. Answers from the clock alone on the
 * twenty-two hours that are neither candidate, so they cost nothing.
 */
export async function isPostTime(env: Env, now: number): Promise<boolean> {
  const hour = new Date(now).getUTCHours();
  if (hour !== morningHour(env) && hour !== happyHour(env)) return false;
  return isPostHour(await postingHours(env, now), now);
}

/**
 * Whether today's post has come round yet — for the slots that retry every
 * tick after it until they land, rather than firing on the hour or not at all.
 */
export async function postedToday(env: Env, now: number): Promise<boolean> {
  const week = await postingHours(env, now);
  const date = new Date(now);
  return date.getUTCHours() >= week[date.getUTCDay()];
}

/**
 * When something posted now closes: at the next post, which for anything that
 * went up with the day's own post is tomorrow's.
 */
export async function closesAt(env: Env, now: number): Promise<number> {
  return nextPostTime(await postingHours(env, now), now);
}
