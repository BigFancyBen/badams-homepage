import { authorized } from "./auth";
import { logToDiscord } from "./discord";
import { classify } from "./classify";
import { compress } from "./compress";
import { forgetStaleEphemeralReplies } from "./db";
import { backfill, ingest } from "./ingest";
import { handleInteraction } from "./interactions";
import {
  closeDueMatchups,
  postDrinkMatchupIfDue,
  postMatchupIfDue,
  postStandingsIfDue,
  repairCard,
} from "./matchups";
import {
  closeDueRounds,
  postDrinkRoundIfDue,
  postFoodRoundIfDue,
  postPlaceRoundIfDue,
  postPlacementRoundIfDue,
  repairRoundCard,
} from "./rounds";
import {
  closeDueContests,
  openDueVoting,
  postCaptionContestIfDue,
} from "./contests";
import { flushDigestHeadlines } from "./digest";
import { findPlayers, mergePlayers } from "./players";
import { settleParkedCards } from "./settle";
import { currentWeekly, postWeeklyIfDue } from "./weekly";
import type { Env, Interaction } from "./types";
import { verifyDiscordRequest } from "./verify";

/**
 * `?count=` on the manual post route: a positive integer, or undefined to let
 * MATCHUPS_PER_SLOT decide. Junk is ignored rather than rejected — this is a
 * hand-driven route, and the useful answer to a typo is the configured batch.
 */
function batchCount(raw: string | null): number | undefined {
  const count = Number(raw);
  return raw !== null && Number.isInteger(count) && count > 0 ? count : undefined;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/interactions" && request.method === "POST") {
      const body = await request.text();
      const valid = await verifyDiscordRequest(
        request,
        body,
        env.DISCORD_PUBLIC_KEY
      );
      // Discord probes with a deliberately bad signature when you save the
      // endpoint URL and expects a 401 back.
      if (!valid) return new Response("Bad request signature", { status: 401 });

      try {
        return await handleInteraction(env, JSON.parse(body) as Interaction);
      } catch (error) {
        await logToDiscord(env, `Interaction failed: ${String(error)}`);
        return Response.json({
          type: 4,
          data: { content: "Something broke. Try again.", flags: 64 },
        });
      }
    }

    if (url.pathname === "/backfill") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      const pages = Math.min(Number(url.searchParams.get("pages") ?? "1"), 5);
      try {
        return Response.json(await backfill(env, pages));
      } catch (error) {
        // This route gets run by hand, usually while working out whether the
        // bot can actually see the channel. A readable reason beats a stack.
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Backfill failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // Posts a matchup immediately, ignoring the cadence floor. There is no way
    // to trigger a cron by hand, and waiting an hour to test a change is not a
    // workable loop. Refuses once the slot's matchups are all open unless
    // `overlap=1`, which puts a bonus matchup up beside the running ones.
    // `count=` overrides MATCHUPS_PER_SLOT for the one call. A bonus post never
    // claims the hour's slot, so the schedule carries on untouched.
    if (url.pathname === "/admin/post-matchup") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      try {
        // Each bonus posts its own slot on demand: that category only, running
        // beside whatever is open, on a flat window. A bonus always overlaps.
        //
        // A table rather than a chain of ternaries. There are six of these now
        // and each one used to appear three times — the call, the label and
        // the reason — in three separately-nested conditionals that had to
        // stay in the same order to keep saying the same thing.
        const bonuses = [
          {
            flag: "place",
            label: "place round",
            post: () => postPlaceRoundIfDue(env, Date.now(), { force: true }),
            reason:
              "fewer than three places available to rank, or too many of them one person's",
          },
          {
            flag: "foodround",
            label: "food round",
            post: () => postFoodRoundIfDue(env, Date.now(), { force: true }),
            reason:
              "fewer than three plates available to rank, or too many of them one person's",
          },
          {
            flag: "drinkround",
            label: "drink round",
            post: () => postDrinkRoundIfDue(env, Date.now(), { force: true }),
            reason:
              "fewer than three drinks available to rank, or too many of them one person's",
          },
          {
            flag: "placement",
            label: "placement round",
            post: () => postPlacementRoundIfDue(env, Date.now(), { force: true }),
            reason:
              "no new cooking inside the window, or its one new photograph has no legal opponent",
          },
          {
            flag: "drink",
            label: "drink",
            post: () => postDrinkMatchupIfDue(env, Date.now(), { force: true }),
            reason:
              "fewer than two drinks in the catalog, only one person's drinks, or both are already live",
          },
          {
            flag: "caption",
            label: "caption contest",
            post: () => postCaptionContestIfDue(env, Date.now(), { force: true }),
            reason:
              "a contest is already live, or there is nothing in the ingredient/pet/document/screenshot/other categories to draw",
          },
          {
            flag: "weekly",
            label: "weekly scrandle",
            post: () => postWeeklyIfDue(env, Date.now(), { force: true }),
            reason: "too little voted-on cooking to draw a puzzle from",
          },
        ];

        const bonus = bonuses.find(
          (candidate) => url.searchParams.get(candidate.flag) === "1"
        );
        const overlap =
          Boolean(bonus) || url.searchParams.get("overlap") === "1";

        const posted = bonus
          ? await bonus.post()
          : await postMatchupIfDue(env, Date.now(), {
              force: true,
              overlap,
              // How many everyday matchups to put up, overriding
              // MATCHUPS_PER_SLOT. The simulation suite drives the draw one
              // matchup at a time and the batch three at a time, and neither
              // can restart the worker to change a var.
              count: batchCount(url.searchParams.get("count")),
            });

        await flushDigestHeadlines(env, Date.now());
        return Response.json({
          posted,
          kind: bonus?.label ?? "matchup",
          reason: posted
            ? null
            : (bonus?.reason ??
              (overlap
                ? "no pair could be drawn"
                : "the slot's matchups are already open, or no pair could be drawn")),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Manual post failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // Closes whatever is open right now, ignoring closes_at — every matchup
    // and every ranking round, which is what "whatever is open" has always
    // meant here. Same reason as the manual post: a cron cannot be fired by
    // hand, and the close path is the one most worth exercising on demand.
    if (url.pathname === "/admin/close-matchup") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      try {
        const now = Date.now();
        const closed = await closeDueMatchups(env, now, { force: true });
        const rounds = await closeDueRounds(env, now, { force: true });
        // Contests that are being voted on, not ones still being written.
        // Forcing both phases from one route would shut a contest before
        // anybody could vote in it — /admin/open-vote is the other half.
        const contests = await closeDueContests(env, now, { force: true });
        await flushDigestHeadlines(env, now);
        return Response.json({ closed, rounds, contests });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Manual close failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // Ends a caption contest's writing phase early and puts the vote up. Its
    // own route rather than a flag on the close, because the two halves have
    // to be callable separately: forcing them together would open a vote and
    // shut it in the same request, which is no use to anybody wanting to see
    // the thing work.
    if (url.pathname === "/admin/open-vote") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      try {
        const opened = await openDueVoting(env, Date.now(), { force: true });
        await flushDigestHeadlines(env, Date.now());
        return Response.json({
          opened,
          reason: opened ? null : "no contest is collecting captions",
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Manual vote open failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // Puts a card back on a message that went out without one, or with one
    // Discord failed to fetch. Uploads it, so there is nothing to fetch.
    if (url.pathname === "/admin/repair-card") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      // Either an id or the Discord message it went out as. The message id is
      // what a broken round actually hands you — it is the last segment of the
      // message link — and a card-less post shows its id nowhere at all. By
      // message it could be either kind, so try the matchups and then the
      // ranking rounds.
      const messageId = url.searchParams.get("message");
      const matchupId = Number(url.searchParams.get("matchup"));
      const roundId = Number(url.searchParams.get("round"));
      const byMatchup = Number.isInteger(matchupId) && matchupId > 0;
      const byRound = Number.isInteger(roundId) && roundId > 0;
      if (!messageId && !byMatchup && !byRound) {
        return Response.json(
          {
            ok: false,
            error: "pass ?matchup=<id>, ?round=<id> or ?message=<discord id>",
          },
          { status: 400 }
        );
      }
      try {
        if (byRound) {
          return Response.json(await repairRoundCard(env, { roundId }));
        }
        if (byMatchup) {
          return Response.json(await repairCard(env, { matchupId }));
        }
        const asMatchup = await repairCard(env, { messageId: messageId! });
        if (asMatchup.repaired || asMatchup.reason !== "no such matchup") {
          return Response.json(asMatchup);
        }
        return Response.json(
          await repairRoundCard(env, { messageId: messageId! })
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Card repair failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    if (url.pathname === "/admin/classify") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      try {
        const limit = Number(url.searchParams.get("limit") ?? "20");
        return Response.json(await classify(env, limit));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Classify failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // Shrinks photographs still stored as they arrived. The tick does a few
    // at a time; this is for draining the backlog without waiting for it.
    // Loop it until `remaining` is zero.
    if (url.pathname === "/admin/compress") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      try {
        const limit = Number(url.searchParams.get("limit") ?? "10");
        return Response.json(await compress(env, limit));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Compress failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // Who the catalog thinks it knows. `?q=` matches part of a username; the
    // point of it is finding the id of somebody's old account before merging
    // it away, which is otherwise a trip through Discord's developer mode.
    if (url.pathname === "/admin/players") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      try {
        return Response.json({
          ok: true,
          players: await findPlayers(env, url.searchParams.get("q") ?? undefined),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // Folds one account into another: everything `from` posted and voted on
    // becomes `to`'s, and `from` disappears. Dry by default — pass `confirm=1`
    // to actually write. See src/players.ts.
    if (url.pathname === "/admin/merge-player") {
      if (!(await authorized(request, env.BACKFILL_SECRET))) {
        return new Response("Nope", { status: 403 });
      }
      const from = url.searchParams.get("from") ?? "";
      const to = url.searchParams.get("to") ?? "";
      const confirm = url.searchParams.get("confirm") === "1";
      try {
        const report = await mergePlayers(env, from, to, !confirm);
        if (!report.ok) return Response.json(report, { status: 400 });
        if (confirm) {
          await logToDiscord(
            env,
            `Merged player ${from} into ${to}: ${JSON.stringify(report.moved)} moved, ` +
              `${JSON.stringify(report.dropped)} dropped as duplicates.`
          );
        }
        return Response.json(report);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await logToDiscord(env, `Player merge failed: ${reason}`);
        return Response.json({ ok: false, error: reason }, { status: 502 });
      }
    }

    // The week's Scrandle, as the site reads it. The site takes the same file
    // straight from the public bucket; this is here so the puzzle can be
    // looked at where the bucket is not public, which is every local run.
    if (url.pathname === "/weekly") {
      const body = await currentWeekly(env);
      if (!body) return new Response("No puzzle yet", { status: 404 });
      return new Response(body, {
        headers: {
          "content-type": "application/json",
          "access-control-allow-origin": "*",
          "cache-control": "public, max-age=300",
        },
      });
    }

    if (url.pathname === "/health") {
      return new Response("ok");
    }

    return new Response("scrandle", { status: 200 });
  },

  /**
   * One tick does everything: pull new photos, close what is due, post what is
   * due. Cron failures are silent and do not retry, so the whole thing is
   * wrapped and anything that escapes goes to the logs webhook.
   */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const now = Date.now();

    try {
      const report = await ingest(env);
      // A GIF or a WebP being turned away is the format filter doing its job —
      // someone posted a reaction GIF, and it is not meant to end up in the
      // pool. Only a download or a write that actually failed is worth a line;
      // the count is still in the ingest report either way. The reason comes
      // with it: a bare number cannot tell a dead attachment URL from a D1
      // blip, and only one of those is worth getting out of bed for.
      if (report.failed > 0) {
        await logToDiscord(
          env,
          `Ingest: ${report.failed} failed. First: ${report.firstFailure}`
        );
      }
    } catch (error) {
      await logToDiscord(env, `Ingest failed: ${String(error)}`);
    }

    // Shrink what ingest just stored, and a few of the backlog behind it.
    // Before the classifier, so it is sent the small copy rather than the
    // original — which is also the only way a photograph over the vision
    // API's size limit ever gets a label.
    try {
      const shrunk = await compress(env);
      if (shrunk.failed > 0) {
        await logToDiscord(
          env,
          `Compress: ${shrunk.failed} failed, ${shrunk.remaining} left. First: ${shrunk.firstFailure}`
        );
      }
    } catch (error) {
      await logToDiscord(env, `Compress failed: ${String(error)}`);
    }

    // Classify before anything else touches the catalog — matchmaking skips
    // unlabelled dishes, so an unclassified photo is invisible to the game.
    try {
      const labelled = await classify(env);
      if (labelled.failed > 0) {
        await logToDiscord(
          env,
          `Classify: ${labelled.failed} failed, ${labelled.remaining} left.`
        );
      }
    } catch (error) {
      await logToDiscord(env, `Classify failed: ${String(error)}`);
    }

    try {
      await settleParkedCards(env);
    } catch (error) {
      await logToDiscord(env, `Parked card edits failed: ${String(error)}`);
    }

    try {
      await closeDueMatchups(env, now);
    } catch (error) {
      await logToDiscord(env, `Close failed: ${String(error)}`);
    }

    // Its own try, so a ranking round that cannot close does not also stop the
    // matchups closing, or the reverse.
    try {
      await closeDueRounds(env, now);
    } catch (error) {
      await logToDiscord(env, `Round close failed: ${String(error)}`);
    }

    // Every close before any post, so the results thread's headline is in the
    // channel above the day's new cards. See src/digest.ts.
    try {
      await closeDueContests(env, now);
    } catch (error) {
      await logToDiscord(env, `Caption contest close failed: ${String(error)}`);
    }

    try {
      await postMatchupIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Post failed: ${String(error)}`);
    }

    // After the everyday matchup, and deliberately not gated on it: these run
    // alongside whatever is open rather than instead of it. Each fires only on
    // its own day and hour, so most ticks post none of them.
    try {
      await postPlaceRoundIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Place round failed: ${String(error)}`);
    }

    // The themed fives. Same machinery as the place round and the same
    // reason they are separate calls: one that cannot draw a card must not
    // stop the others trying.
    try {
      await postFoodRoundIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Food round failed: ${String(error)}`);
    }

    try {
      await postDrinkRoundIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Drink round failed: ${String(error)}`);
    }

    // The placement round, which is a draw rather than a theme: the week's new
    // cooking, so it arrives with a rating instead of the opening one.
    try {
      await postPlacementRoundIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Placement round failed: ${String(error)}`);
    }

    try {
      await postDrinkMatchupIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Drink matchup failed: ${String(error)}`);
    }

    // The caption contest moves through three states rather than two, so it
    // gets three calls. Opening the vote comes before opening a new contest:
    // a contest refuses to start while another is live, and the one whose
    // writing just ended is still live until its vote is up.
    try {
      await openDueVoting(env, now);
    } catch (error) {
      await logToDiscord(env, `Caption vote failed to open: ${String(error)}`);
    }

    try {
      await postCaptionContestIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Caption contest failed: ${String(error)}`);
    }

    try {
      await postStandingsIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Standings failed: ${String(error)}`);
    }

    // After the standings, so on the day they share the table goes up first
    // and the new puzzle is the last thing in the channel.
    try {
      await postWeeklyIfDue(env, now);
    } catch (error) {
      await logToDiscord(env, `Weekly scrandle failed: ${String(error)}`);
    }

    // One headline edit per thread that grew, rather than one per post.
    try {
      await flushDigestHeadlines(env, now);
    } catch (error) {
      await logToDiscord(env, `Digest headline failed: ${String(error)}`);
    }

    // Housekeeping, last because nothing waits on it. The tokens that let a
    // click edit the reply the last click sent are dead a quarter of an hour
    // after they are written, and there is no point keeping a credential past
    // the moment it stops meaning anything.
    try {
      await forgetStaleEphemeralReplies(env, now - 15 * 60 * 1000);
    } catch (error) {
      await logToDiscord(env, `Ephemeral sweep failed: ${String(error)}`);
    }
  },
};
