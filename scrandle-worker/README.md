# scrandle-worker

The whole game. One Cloudflare Worker, one hourly cron, no frontend.

- `scheduled()` — ingest new photos, close what is due, post what is due, post weekly standings, draw the weekly Scrandle
- `fetch()` — `POST /interactions` for button clicks, plus `/backfill`, `/weekly` and `/health`

The one thing that is not in Discord is the weekly Scrandle, which is played
at `benadams.dev/scrandle/play`. The Worker draws it and announces it; the
site only reads a file. See **The weekly Scrandle is a file** below.

Three shapes of round. The everyday matchup is a pair with a button each, in
`matchups.ts`. A ranking round puts up to five photographs on one card and each
voter ranks them, in `rounds.ts` — its own tables, its own close path, the same
ratings underneath. The caption contest is in `contests.ts` and is the odd one
out: players write rather than judge, and nothing gets a rating.

One post a day. At 9am the bot opens two threads together: one with
everything that closed since the last post, and one with five cooking matchups
and whatever the weekday adds — places ranked on Monday, five of one kind of
plate on Wednesday, the week's new cooking on Thursday, the caption contest
across the weekend on everything left over, and the standings and the Scrandle
on Sunday. On Thursday and Friday, the days with drinks, the whole post waits
for happy hour at 5pm and the drinks go in with the cooking: as many as there
is drink to post, and five of one kind of drink on Friday. Every vote closes
with the next day's post, so its result is in the next day's results thread.
See **One post a day: a voting thread and a results thread**.

The Wednesday and Friday fives are *themed*: five pastas, five steaks, five
beers. Ranking five things asks a question a pair does not, and it only works
when the five are comparable — so the classifier labels every dish and drink
with a `kind` as well as a category, and the round is built around one of them.
See **Kinds** below.

Thursday's five is the other kind of round, grouped on recency instead: the
week's new cooking, deliberately unthemed, so a photograph arrives with a
rating rather than the opening one. See **The placement round seeds the week's
new cooking**.

Ratings are Glicko rather than plain Elo: every photograph carries a deviation
alongside its rating, so a photograph nobody has voted on moves a long way on
its first result and a photograph with a history behind it barely moves at all.
See **Ratings carry a deviation** — at a fixed K, on a catalog this deep and a
cadence this slow, nothing ever converged.

Rendering lives in the Next app (`app/api/scrandle/*`) because Workers Free
allows 10ms of CPU per invocation, which cannot rasterize an image. The Worker
builds a signed URL, fetches the PNG itself, and uploads it with the message —
Discord is handed the file, never a link it has to fetch. See **Cards are
uploaded, not linked** below.

## Setup

Windows PowerShell 5.1 has no `&&` operator, so run these one at a time.
`wrangler` is a local devDependency — call it through `npx`, not globally.

If PowerShell refuses with *"npm.ps1 cannot be loaded because running scripts
is disabled"*, use the `.cmd` shims (`npm.cmd`, `npx.cmd`), or run
`Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once, or
just use Git Bash instead.

```bash
npm install
```
```bash
npx wrangler login
```
```bash
npx wrangler d1 create scrandle
```

Paste the printed `database_id` into `wrangler.toml`, then:

```bash
npx wrangler r2 bucket create scrandle-images
```
```bash
npm run migrate
```

Enable public access on the R2 bucket and put its `https://pub-xxxx.r2.dev`
address in `R2_PUBLIC_BASE`. Fill in `DISCORD_CHANNEL_ID`, `DISCORD_GUILD_ID`,
and optionally `TASTER_ROLE_ID` in `wrangler.toml`.

### Secrets

Never in `wrangler.toml`. Cloudflare stores these encrypted and injects them at
runtime — they are not in the bundle and not in git.

```bash
npx wrangler secret put DISCORD_BOT_TOKEN
```
```bash
npx wrangler secret put DISCORD_PUBLIC_KEY
```
```bash
npx wrangler secret put SCRANDLE_IMAGE_SECRET
```
```bash
npx wrangler secret put BACKFILL_SECRET
```
```bash
npx wrangler secret put DISCORD_LOG_WEBHOOK_URL
```

`SCRANDLE_IMAGE_SECRET` must match the value set in the Vercel project — it
signs the render URLs so the endpoints cannot be used as an open image proxy.

For local `npx wrangler dev`, copy `.dev.vars.example` to `.dev.vars` and fill
it in. That file is gitignored.

### Discord

The bot needs **MESSAGE CONTENT INTENT** enabled, or attachments come back
empty even over REST. Invite it with View Channel, Read Message History, Send
Messages, Embed Links, Attach Files, Create Public Threads, Send Messages in
Threads and Manage Threads. Attach Files is for the cards, which go up as
uploads — without it every post that carries one is refused outright. The
thread permissions are because everything goes into a voting
thread or a results thread rather than onto the channel floor — see **Two
posting times a day** below. Manage Threads is only for taking down a thread that opened
for a post that then failed.

After the first deploy:

```bash
npm run deploy
```

paste `https://<your-worker>.workers.dev/interactions` into the Developer
Portal's Interactions Endpoint URL field. Discord verifies it with a
deliberately bad signature and expects a 401, which `verify.ts` handles.

## Deploying

Merging to `main` deploys. `.github/workflows/deploy-scrandle-worker.yml`
applies pending D1 migrations and then runs `wrangler deploy` on any push
touching `scrandle-worker/**`, which includes `wrangler.toml` and
`migrations/` — a schedule change is a deploy like any other, and a new
migration file is one too.

That path matters more than it looks. The Worker ships separately from the
site: Vercel builds the Next app and never touches Cloudflare, so before this
workflow existed a merged `wrangler.toml` change sat on `main` looking live
while the running Worker kept the old vars. The Monday place round was merged
one night and silently skipped the next day for exactly that reason.

The workflow needs one repository secret:

| Secret | Where it comes from |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → My Profile → API Tokens → Create Token → **Edit Cloudflare Workers** template |

Use the template rather than a hand-rolled token — the deploy binds D1 and R2,
so a Workers-Scripts-only token fails at the binding step, not at upload. The
migration step needs **D1 → Edit** on top of that; the template grants it, but
a token minted before D1 was added to it will not have it and the step will
fail on authorization. Re-roll the token from the template if so.

```bash
gh secret set CLOUDFLARE_API_TOKEN --repo BigFancyBen/badams-homepage
```

The token is scoped to a single Cloudflare account, so wrangler resolves the
account itself. If that token ever covers more than one, add
`CLOUDFLARE_ACCOUNT_ID` to the deploy step's `env`.

Deploying by hand still works and is still the right move when testing:

```bash
npm run deploy
```

**Migrations run on merge, before the deploy.** Add a numbered file to
`migrations/`, merge it, and the workflow applies it to the remote D1 and only
then uploads the bundle. That order is the whole point: code that reads a new
column must never be live against a database that lacks it, or every tick
throws until somebody runs `npm run migrate` by hand. Applying is idempotent —
wrangler tracks what has run in `d1_migrations` — so code-only deploys pass
straight through the step.

If the migration fails, the job stops there and the deploy never happens: the
live Worker stays on the old bundle against the old schema, which is a working
pair, rather than new code against a schema that never changed.

`npm run migrate` still exists for applying a migration out of band, and
`npm run migrate:local` is the local equivalent.

### Order matters

Do Vercel before Cloudflare, and backfill before the cron is allowed to post.

**1. Render endpoints first.** The Worker renders every card through
`https://benadams.dev/api/scrandle/...` before it posts. If that endpoint is
returning 503 because `SCRANDLE_IMAGE_SECRET` is not set yet, matchups go out
with no card on them at all — playable, but bare — and each one has to be
repaired by hand afterwards. So: merge, set the env var on Vercel, **redeploy**
(env changes only reach functions on a new deploy), and confirm a signed URL
renders in a browser:

```bash
node ../scripts/scrandle-sign.mjs standings/1 "{\"t\":\"test\",\"rows\":[]}" --base https://benadams.dev
```

**2. Backfill before the first matchup.** The hourly cron starts firing the
moment you deploy, and with two dishes in the catalog it will happily post a
matchup to a channel full of people. Deploy the first time with
`crons = []`, run the backfill, check the catalog looks right, then put the
hourly cron back and redeploy.

### Backfill

Run once by hand to pull in the channel's history:

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/backfill?pages=5"
```

## Running it locally

No Cloudflare account needed — `--local` runs against a local D1 and a local
R2. Everything goes through npm scripts, which work the same in PowerShell,
cmd, and bash:

```bash
npm run migrate:local
```
```bash
npm run dev:local
```

Both generate `wrangler.test.toml` first (gitignored, placeholders only) —
wrangler will not resolve a D1 binding with an empty `database_id`, even in
local mode where the id means nothing.

`npm run db:local -- --command="SELECT * FROM dishes"` queries the local
database. Add `--test-scheduled` to `dev:local` to expose the cron tick at
`GET /__scheduled`, which runs ingest, close, and post exactly as the hourly
trigger would.

### Verifying the bot without posting anything

Put a real `DISCORD_BOT_TOKEN` in `.dev.vars`, start `npm run dev:local`, then:

```bash
curl -H "Authorization: Bearer dev-only-backfill-secret" "http://localhost:8787/backfill?pages=1"
```

That returns a JSON report — `scanned`, `stored`, `duplicates`,
`skippedFormat`, `failed`, `firstFailure`, `more` — or a readable error naming
the channel if the bot cannot see it. It proves the token, the intent, channel access, image
downloads, R2 writes, and sha256 dedupe all work, with no Cloudflare or Vercel
account involved.

**Use `/backfill`, not `/__scheduled`, for this.** With a real token the
scheduled route will post a genuine matchup to the live channel as soon as the
clock hits a named hour, because `last_matchup_slot` starts empty. Backfill
only reads and stores.

### Testing interactions

`POST /interactions` needs a real Ed25519 keypair, because every interaction is
signed and the Worker rejects anything that fails verification. Generate one:

```bash
node -e "const{generateKeyPairSync}=require('node:crypto');const{publicKey,privateKey}=generateKeyPairSync('ed25519');require('node:fs').writeFileSync('.test-key.pem',privateKey.export({type:'pkcs8',format:'pem'}));console.log(publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex'))"
```

Put the printed hex in `.dev.vars` as `DISCORD_PUBLIC_KEY`, then run the suite
against an open matchup:

```bash
npm run test:interactions -- 1 1
```

The first argument is an open matchup id, the second an open ranking round id.

It checks that a bad signature is rejected with 401, PING answers PONG, a vote
records, changing a pick upserts rather than duplicates, another guild is
turned away, a click from a thread under the game's channel is let in while a
thread under any other channel is not, and an unknown `custom_id` is ignored.

With a round id it also walks a whole ballot: the first click opens it, the
second lands after the first, clicking the same photo twice is refused without
reordering anything, a slot that is not in the round is turned away, `Start
over` clears it, and the next click begins a fresh ballot. Leave the second
argument off and those are skipped.

Two blocks cover the running reply. The vote block checks that a second vote
cast from a different card comes back as `DEFERRED_UPDATE_MESSAGE`, having
edited the first one's reply — the 9am batch is five matchups on five messages
and gets one reply between them — and that somebody else's first vote is still
their own message. The ranking block checks the same thing one card at a time:
the first click sends, the ones after it edit, and another card is another
conversation. Editing is a real call to Discord, so both need the mock running
(below) with `DISCORD_API_BASE` pointed at it; without it they are skipped, and
the worker correctly falls back to sending a fresh message every time.

### Testing refused card edits

`npm run test:settle` closes five matchups while the mock refuses every edit,
and checks that the results still post and the cards catch up on a later tick.
It needs the mock and the worker running, set up as below.

### Testing matchmaking

Pair selection is the hardest part to reason about, and a single round tells
you almost nothing. `simulate-matchups.mjs` drives many rounds through the
real worker code and asserts the invariants that only show up over time.

It needs Discord calls to succeed, so point the worker at the bundled mock by
adding `DISCORD_API_BASE=http://127.0.0.1:9911` to `.dev.vars`. That variable
exists only for this — leave it unset everywhere else and the client talks to
the real Discord.

In three terminals:

```bash
npm run mock:discord
```
```bash
npm run dev:local
```
```bash
npm run test:matchups 25
```

If you have more than one worktree of this repo — and you probably do — the
ports collide, and the failure is quiet rather than loud: the second checkout's
requests go to the first one's worker, which is running different code against
a different database, and you spend an hour reading a diff that was never the
problem. Both ends override:

```bash
MOCK_DISCORD_PORT=9931 npm run mock:discord
npx wrangler dev --local --config wrangler.test.toml --port 8842
SCRANDLE_WORKER_URL=http://127.0.0.1:8842 npm run test:matchups 25
```

with `DISCORD_API_BASE` in `.dev.vars` pointed at the mock's port. `wrangler
dev` also leaves `workerd.exe` running after the parent is killed, so check
nothing is still holding the port before blaming the code.

Cards are off by default in the harness: the render endpoints are on Vercel
and want real photographs, and a seeded dish has none, so every post goes out
card-less. To exercise the card path — the render retries and the upload —
point `IMAGE_BASE_URL=http://127.0.0.1:9911` at the mock as well; it answers
every render with a 1×1 PNG. The mock reads multipart posts, and records the
filenames each one uploaded under `uploads` in `mock-discord-log.json`. The
caption contest uploads its photograph out of local R2, which a seeded dish
never put there, so it links it instead unless you `wrangler r2 object put
--local` something under the dish's key first.

It drives each round through `/admin/post-matchup` and `/admin/close-matchup`
rather than the cron, so it needs `BACKFILL_SECRET` in `.dev.vars` (the value
from `.dev.vars.example` is what it assumes). Forcing is deliberate: the cron
only posts on a named hour, so a cron-driven run posts nothing at all unless
you happen to start it at 15:00 UTC. It drives the draw with `?count=1` and the
batch with `?count=3`, which override `MATCHUPS_PER_SLOT` for that one call —
the suite cannot restart the worker to change a var, and the draw invariants
want one matchup a round. The posting schedule has its own
suite — `npm run test:schedule`, which also covers the drink cadence — and this
one is about the draw. Ingest has a third, `npm run test:ingest`, covering the
batching rule that keeps the cursor on a message boundary and the D1 write
retry.

It runs four seeded catalogs, because no single one shows everything.

The **small catalog** is 12 dishes across 4 chefs, all in play, ratings
clustered with two outliers. It strains pair recency and gives the deliberate
mismatch something to find. A 25-round run should leave every dish played 4–5
times and within one of every other dish, with gaps mostly in single digits and
a handful over 150.

The **backlog catalog** is the shape the real channel is in: four dishes that
have already been on the board six times with ratings far from the opening one,
behind 36 that have never played. It checks the rotation — that nothing is
drawn while something less-played was available, and that the veterans stay
benched entirely until the backlog is swept. Weighing rating ahead of the play
count fails this one loudly: the four veterans take over a quarter of the
matchups and the backlog barely moves.

The **trickle catalog** is 40 never-played photos with one new arrival added
between every round, which is the only way to exercise the fresh slot — it
needs new photos to keep arriving, and a fixed seed can only run it dry. It
checks that arrivals take under half the slots and that at least a quarter of
boards are drawn entirely from the backlog. Giving recency the front of the
queue rather than a share of it fails both: every primary is then a photo from
the last fortnight, so arrivals take exactly half the slots and no board is
ever free of one.

The **mixed catalog** is 14 food and 10 drinks, and covers the slot split. It
checks that the everyday draw never reaches a drink and leaves all ten for the
drink slot, that `?drink=1` draws two drinks, and — the sharp one — that a live
drink matchup does not block the next cooking post while still not letting a
second cooking matchup up beside the first. Counting drinks in the
one-at-a-time rule fails the middle two and nothing else, which is exactly the
bug: the drink slot looks like it works and quietly eats a cooking slot a day.

The small and backlog catalogs are also checked for pair repeats inside the
20-matchup recency window, and the small one for a settled catalog's total
barely moving and for no deviation ever widening.

A fifth is the rating change itself: one photograph on the opening deviation
among three settled ones, all on the same rating, with every voter picking the
newcomer every time. Four dishes rather than a deep catalog because the
rotation decides how often it plays — a sweep of four is two matchups, so it is
drawn about every other round, where on twelve it would play once in six and
there would be no curve to look at.

It reaches 1790 in six games against the 1566 a fixed `K` of 24 would have
managed, and the suite checks the gap rather than the number, so the assertion
survives the rotation handing it a different run. It also has to move further
than the settled dish it beat drops in every one of those matchups, and its
last matchup has to move it less than its first did. That asymmetry, and that
slowing down, are the two things a fixed `K` could not express.

### Testing caption contests

```bash
npm run test:contests
```

A contest has two live phases and three transitions, one more than anything
else here, and most of what can go wrong lives in the seams. Captions and
ballots are written straight into the database rather than clicked — the
button path is signed and has its own suite — so this one is about the
engine.

Three scenarios. The **full contest** walks one photograph through writing,
voting and the result, with three ballots whose Borda arithmetic is small
enough to do in your head: it checks the bot's caption is the name the
classifier wrote and that it arrives only when the vote opens, that slots are
numbered from one, that the points are what the ballots say, and that no
points are invented — every ballot is worth exactly 3+2+1 and no more.

The **abandoned** one has a single caption in it. The vote must not open, the
bot must not enter a contest that never ran, and the slot must free up
immediately so the next weekend is not blocked by a contest nobody entered.

The **shuffle** runs twelve contests with the same four writers in the same
order every time and checks slot 1 does not always go to whoever wrote first.
Without the shuffle that is exactly what happens, and people learn to read
the slot instead of the caption. It also confirms the rotation holds — twelve
photographs over twelve contests, none drawn twice.

### Testing ranking rounds

`simulate-rounds.mjs` is the same idea for the weekly place round, and needs
the same mock and dev server running:

```bash
npm run test:rounds 15
```

It seeds places rather than food — the round draws nothing else, so a food
seed would leave every query empty and the suite would pass having tested
nothing — posts each round through `/admin/post-matchup?place=1`, writes
ballots straight into `round_votes`, and closes through
`/admin/close-matchup`.

Six catalogs. A **deep** one of 40 places across 8 people, with six voters
ranking in six different orders, covers the rotation, the two-per-person cap,
and the rule that a round is one match played rather than one per comparison.
A **unanimous** one, where five voters submit the same order, is the only place
the arithmetic is legible: it checks that the photo everyone put first wins,
that the finishing order is the ranked order, and that a clean sweep of a
five-way round is worth a little under four matchup shutouts — which is what
Glicko's prior does in place of dividing K by `n-1`. The deep catalog cannot
show that, because six voters disagreeing split every pair near even and
nothing moves more than a point.

The third is the one worth having: **nobody ranks more than one photo**. That
is the ballot most people will actually cast, and it checks that a single click
still scores, still beats the four it did not rank, and still leaves those four
unscored against each other. It is seeded unrated, because that is also the
common case — a one-click ballot on a card of newcomers is exactly what the
placement round collects — and because it is where the deviation stops being an
accounting detail. Slots 1 and 2 are judged four times, slots 3 to 5 twice, so
the round knows more about the top of the card than the bottom and the
movements deliberately do not cancel.

The fourth is a **placement round**: the same unanimous ballots on five
photographs nobody has ever voted on. One card spreads them across 500 rating
points, where the identical card on settled ratings spreads them across 73 —
which is the entire reason the placement slot exists, and the thing a fixed K
could not do.

Two more cover the themed food round, which is the same machinery pointed at a
pool that has kinds in it. The **themed catalog** holds four kinds deep enough
to fill a card, a handful of `other`, and a fifth kind that is one person's
entire collection: it checks that every round is all one kind, that `other` is
never themed on, that a kind nobody can field a card from is not drawn, and
that the kinds rotate rather than the draw landing on burgers every week. The
**unthemeable catalog** is six plates and six kinds, and checks the fallback —
a week where nothing can be themed still gets a round, and that round is
honestly a mixed one.

### Testing the placement round

```bash
npm run test:placement
```

Same mock and dev server as the others. The placement slot is a *draw* before
it is a round, and what this covers is which of four shapes a week arrives in:

- **A full week** — eight new photographs across three people, on top of a
  played backlog. The card is five, all of them new and unplayed, and no more
  than two from one kitchen while there is a choice.
- **One person's week** — five photographs from one person and nobody else
  cooking. The card still fills. The two-per-poster rule is a preference here
  and not the place round's hard cap, because refusing to rank somebody's
  Saturday is refusing to seed any of it.
- **Nothing new** — unplayed but old, and recent but already played, which are
  the two ways the filter could be got wrong. Nothing posts, and the slot is
  deliberately not marked used, so the next tick tries again.
- **Too few for a card** — two newcomers from two kitchens meet each other; two
  from one kitchen never can, so the newest goes up against the catalog
  instead; and a lone newcomer whose category holds nobody else posts nothing
  rather than bending the rule that two of your own never meet.

The sharp one is that a placement pair is marked a bonus. It is a food pair,
and food is what the everyday matchup draws, so under the old
work-it-out-from-the-category rule it would have counted as the day's cooking
matchup and blacked out the next slot. The suite checks the flag is set and
that the everyday matchup can still post beside it.

### Testing the standings and the weekly draw

```bash
npm run test:weekly
```

No mock and no dev server — these are the two pieces of the week that are
arithmetic. For the standings: that last week's ranks come back out of last
week's ratings, that a climb names exactly the chefs who were ahead and are now
behind, that a place gained because somebody dropped out names nobody, and that
a chef who was not on the last post is new rather than a climber. For the
weekly Scrandle: 500 seeded draws from a sixty-plate catalog, checking no plate
repeats inside a puzzle, no two plates from one kitchen meet, every pair is far
enough apart to have an answer, and the answer is not always on the same side.

The end-to-end path — the post, the card payload, the file in the bucket —
runs under `wrangler dev --local --test-scheduled` with the mock, on a Sunday
after 18:00 UTC or with `/admin/post-matchup?weekly=1` on any day, and
`GET /weekly` reads back what was written.

### Forcing a post by hand

There is no way to fire a cron on demand, so three admin routes stand in. All
take the secret as a header, `Authorization: Bearer <BACKFILL_SECRET>` — never in
the URL, which is the part every log keeps.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup"
```

Posts an ordinary matchup now, ignoring the schedule. Refuses while one is
open. Add `&overlap=1` to post a bonus one alongside the open matchup instead
of refusing — it draws around whatever is already live, so no photograph
appears in two matchups at once, and it does not claim the hour's slot.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup?place=1"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup?placement=1"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup?drink=1"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup?caption=1"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup?foodround=1"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup?drinkround=1"
```

Posts one of the other slots on demand — `place=1` for the five-photo place
ranking round, `drink=1` for drink-vs-drink,
`foodround=1` and `drinkround=1` for the themed fives, `placement=1` for the
week's new cooking — the same thing the scheduled cron does. Always overlaps,
and closes with the next post like everything else. `place=1` answers `{"posted":false}` when
fewer than three places are available to rank, or when the per-poster cap
leaves it short; `drink=1` answers the same when the catalog holds fewer than
two drinks or they are all one person's; `placement=1` when there is no new
cooking inside the window at all, or its one new photograph has no legal
opponent. Forcing ignores the cadence entirely, so `drink=1` posts on a day the
slot would not have fired on.

The flags are read in the order they are listed in `index.ts`, and the first
one set wins — passing two is a request nobody meant to make, not two posts.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/post-matchup?weekly=1"
```

Draws a new weekly Scrandle now, publishes it and announces it. It replaces the
puzzle on the site, so anyone half way through the old one starts again. It
does not move the calendar: the next scheduled day still draws.

`caption=1` opens a caption contest. It refuses while another is live —
forced or not, because two open contests would ask people to write and to
rank at the same time on two photographs in one channel.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/open-vote"
```

Ends a contest's writing phase early and puts the vote up. Its own route
rather than a flag on the close, because the two halves have to be callable
separately — forcing them together would open a vote and shut it in the same
request. Answers `{"opened":0}` when nothing is collecting captions.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/close-matchup"
```

Closes everything open right now, ignoring `closes_at` — matchups, ranking
rounds and contests being voted on. Answers `{"closed":N,"rounds":N,
"contests":N}`. Contests still collecting captions are deliberately left
alone; `/admin/open-vote` is what moves those on.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/repair-card?message=<discord message id>"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/repair-card?matchup=<id>"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/repair-card?round=<id>"
```

Takes the Discord message id — the last segment of the message link, and the
only handle a card-less round gives you — or a matchup id, or a ranking round
id. By message it tries the matchups first and then the rounds, so you do not
have to know which kind you are looking at.

Puts a card back on a matchup that went out without one — or one posted before
cards were proven, where Discord holds a failure it will never re-fetch. It
re-renders, writes the copy under a stamped key, and edits only the embed, so
the text and the vote buttons are untouched. Open matchups get the matchup card
on the post they went out as; closed ones get the result card on the result
post, which is a different message. Either link finds the round, so it does not
matter which of the two you paste. It answers `{"repaired":true}`, or a reason
why not. Check the channel to see whether the new copy took: the edit's reply
does not say (see below), so the route does not pretend to.

### Merging two accounts

Somebody remakes their Discord account and everything they did stays behind
under the old snowflake: their cooking sits under a second name in the chef
standings, their votes count as a stranger's, and the one-vote-each rule stops
applying to them. Two routes fix that.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/players?q=edwards"
```

Everybody whose username matches, with the id and the counts beside it —
dishes, votes, ballots, contest entries. This is how you find the old id;
`q=` is optional and lists everyone without it.

```bash
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/merge-player?from=<old id>&to=<new id>"
curl -H "Authorization: Bearer <BACKFILL_SECRET>" "https://<your-worker>.workers.dev/admin/merge-player?from=<old id>&to=<new id>&confirm=1"
```

The first is a dry run — it reports what would move and what would be dropped
and writes nothing. Add `confirm=1` to do it. Everything `from` posted and
voted on becomes `to`'s, the old `players` row goes, and the surviving row
keeps the earlier `first_seen`. `to` does not have to exist yet.

Where both accounts answered the same question — a matchup both voted in, a
round both ranked, a contest both entered — the surviving account's answer
stands and the old one's is dropped, counted separately in the report. Two
ballots cannot be averaged into one. Everything else moves. It runs as one D1
batch, so a failure leaves the person unmerged rather than half-merged, and
running it twice is a no-op.

Then add the pair to `MERGED_ACCOUNTS` in `src/players.ts`. The old account's
messages are still in the channel, so without it a re-read would bring the old
name back as a second row. With it, ingest files the old account's photographs
under the new one, and a click from the old account is turned away rather than
counted as a second vote.

## Behaviour notes

- **The bucket keeps a web-sized copy, not the original.** Nothing in the game
  shows a photograph at the size the phone made it: the cards crop to a few
  hundred pixels, the site's game to 960, and the original is still on
  Discord, one jump link away. So after ingest a compress pass
  (`src/compress.ts`) swaps each stored photograph for a copy with its long
  edge at 1600 and JPEG quality 80, written over the original under the same
  key. The same key is the point — every card, every URL already handed out
  and the weekly puzzle's frozen file keep working without knowing.
  The Worker cannot shrink anything on ten milliseconds of CPU, so like the
  cards it asks the site: `/api/scrandle/compress`, signed, which fetches the
  photograph from the bucket and hands back the smaller one.
  Ingest itself is untouched and still stores what arrived, because the hash a
  photograph is deduplicated on has to be the hash of what was posted. The
  pass runs straight after it, newest first, so this hour's photographs are
  small by the end of the tick and six of the backlog go with them. It runs
  before the classifier, which is therefore sent the small copy.
  The overwrite cannot be taken back, so it is guarded: the answer has to say
  it is a JPEG, start like one, and be smaller than what is there. A
  photograph the copy would not shrink is left alone and marked done. One the
  site could not shrink gets three tries (migration 0013) and is then left as
  it arrived. A failure that is the site's rather than the photograph's — the
  route not deployed yet, the secret missing, the site down — stops the run
  and is counted against nothing, because the Worker deploys before the site
  does and three ticks of a missing route would otherwise write off the newest
  photographs for good.
  Two side effects, both wanted. The copy has its EXIF orientation applied and
  its metadata dropped, and a phone photograph's metadata says where it was
  taken. And a PNG becomes a JPEG under its `.png` key; readers go by the
  object's content type, which is right.
  What it costs: if somebody deletes their Discord message, the full-size
  original is gone and the 1600-pixel copy is all there is.
  Hurry the backlog with `/admin/compress?limit=25` in a loop (with the `Authorization` header); it
  reports `savedBytes` and `remaining`.
- **Only JPEG and PNG are ingested.** satori rasterizes those two; a WebP or
  GIF would ingest fine and then fail to render mid-matchup. They are dropped
  while the page is being read, before they can take up a slot in the ten-image
  budget — a burst of reaction GIFs used to fill all ten and store nothing.
  Skips are counted in the ingest report but deliberately not logged: a
  reaction GIF being turned away is the filter working, and nobody wants to be
  told about it every time it happens. The logs webhook hears about downloads
  and writes that failed, and now hears why the first one failed.
- **Ingest batches whole messages, never part of one.** Discord's `after` and
  `before` cursors are exclusive, so a cursor left on a half-handled message
  skips the rest of its attachments permanently — and a meal posted as three
  photos is the common case. The budget is spent in whole messages so the
  cursor always lands on a boundary. A single message carrying more than the
  budget is taken anyway: refusing it would park the cursor in front of it and
  stall ingest for good.
- **Idempotent D1 writes are retried.** `D1_ERROR: Network connection lost` is
  on [Cloudflare's list of transient D1 errors][d1-errors], and since September
  2025 D1 retries them itself — but only for statements it can prove are
  read-only. Writes are left to the caller, so an hourly ingest could die on a
  blip that a `SELECT` two lines earlier would have shrugged off. `retryWrite`
  in `db.ts` covers the writes that are safe to repeat: the cursor upsert, the
  chef upsert, and the `ON CONFLICT`-guarded dish insert. Nothing else.
- **Chefs are written before their dishes.** A dish row whose poster never made
  it into `players` reads as "unknown chef" for good, because the dedupe check
  skips that message on every later run and the upsert never gets a second
  chance. Writing chefs first means a failure there leaves nothing committed
  and the batch simply runs again next tick.

[d1-errors]: https://developers.cloudflare.com/d1/observability/debug-d1/#error-list
[proxy-878]: https://github.com/discord/discord-api-docs/issues/878
[proxy-6694]: https://github.com/discord/discord-api-docs/issues/6694
- **Cards are uploaded, not linked.** The Worker fetches the card from the
  render endpoint and uploads the PNG with the message that shows it — the
  embed's image is `attachment://matchup-203.png`, which Discord resolves
  against the file in the same request. Discord has the bytes before the
  message exists, and serves them off its own CDN.
  The history is why. A linked embed image is a fetch Discord makes through
  its media proxy, once, at post time, caching whatever it gets against that
  URL for good. Linking the render directly broke on slow renders — two
  full-size landscapes take seconds to rasterize — and a place round went out
  with no image on it. Mirroring the render into R2 first and linking the
  `pub-….r2.dev` copy fixed the slow render but not the proxy, which drops
  perfectly good files now and then ([#878][proxy-878], [#6694][proxy-6694]):
  on 14 September 2026 two of a five-card batch went out blank, and on 28
  September four of five did, every one a valid PNG sitting in R2 when checked
  an hour later. Reading Discord's reply for the proxied image's size was
  tried for one day as a check, and is useless — it reads 0 by 0 for cards
  that then load fine, and six of seven were "repaired" for nothing. An upload
  leaves the proxy nothing to fetch, which is the only fix that is not a
  guess about when the proxy has finished.
  The render still retries twice more on a fresh URL if it is slow or fails.
  Uploads need the **Attach Files** permission, and a file over 10 MB is
  refused — a card is a megabyte or two. The caption contest's photograph is
  uploaded too, read straight out of R2, and falls back to the link only for
  a photograph too big to upload.
- **A matchup with no card still posts.** If all three render attempts fail,
  the round goes out as jump links and vote buttons with no embed at all,
  rather than an embed pointing at nothing. It stays playable, the logs
  webhook says so, and `/admin/repair-card` uploads the card onto the message
  afterwards — the same route fixes a card that went out as a link before
  uploads existed and never loaded. The weekly standings post is the
  exception — it is nothing *but* the card, so it waits for the next tick
  instead.
- **Matchups never ping the role.** A ping would correlate with new dishes
  entering the pool, which tells people which photo is the new one. The weekly
  standings post is the only thing that pings.
- **The standings lead with rank, not rating.** The card used to carry one
  number per chef, the rating change, and +14 reads the same whether it took
  somebody from fourth to first or left them where they were. Now a climb is a
  filled green block with the places gained and a stripe down the row, a fall
  is the same shape hollow, a chef who was not on last week's post is marked
  new, and somebody who held their place gets nothing — so the eye lands on who
  moved. The rating change is still there, a size down at the far right. The
  message text says it in words as well — "▲ **ben** up 2 places to #1, past
  mara and greg" — for up to three climbs, biggest first, because the card is
  an image and that is the line people want to quote back.
  Last week's ranks are sorted out of the snapshot of last week's ratings
  rather than stored, so nothing needed migrating. The snapshot covers the
  whole table rather than the twelve rows on the card, so arriving in twelfth
  from thirteenth is a climb and not an appearance from nowhere. "Past" is
  worked out, not assumed from the gap: a place gained because the chef above
  dropped out names nobody.
- **The weekly Scrandle is a file.** Twice a week the Worker draws ten pairs of
  voted-on plates, writes them to `weekly/<n>.json` and `weekly/current.json`
  in the public bucket, and posts a link. The page at `/scrandle/play` reads
  `current.json` and nothing else — it never talks to the Worker or to D1.
  The bucket was already public and the site already knew its address, and a
  puzzle that is a file cannot change under somebody half way through it: the
  ratings in it are the ratings on the day it was drawn.
  The game is the one the channel is named after. Each round shows two plates
  and asks which the channel rated higher; the ratings and the chefs appear
  after the pick. Progress is kept in the browser against the puzzle's number,
  so a new puzzle is a clean start and a reload is not a second go.
  The draw keeps the board's rules — no plate twice in a puzzle, never two
  from one kitchen — and adds one: a pair must be at least fifteen points
  apart, or there is no answer to get right. Plates from the last six puzzles
  go to the back of the queue rather than out of it. Only food that has played
  is drawn; an unplayed plate is on the opening rating, and which of two 1500s
  the channel preferred is not a question. Under five drawable pairs it posts
  nothing.
  It is gated like the standings rather than like the rounds: any tick on
  one of the `WEEKLY_WEEKDAY` days at or after that day's post, once per day
  — Sunday and Wednesday. It kept the name from when it was one a week.
  The order is publish, announce, record, and a puzzle is read back from its
  numbered file if it is already there — so a tick that published and then
  failed to post announces the same puzzle an hour later instead of drawing a
  second one. It does not ping.
- **Sides are randomized** for the same reason — position 1 is not always the
  newer dish.
- **Votes are ephemeral until the round closes.** Nobody sees who voted or the
  running tally while it is running, which is why this uses buttons rather than
  a native Discord poll. The close then publishes the ballot as a second embed
  under the result card — who voted for what, in the order they voted. That is
  a deliberate reversal of half the original reasoning: the secrecy was there
  to stop bandwagoning, closing the round ends the reason for it, and who
  picked what is the part people actually want to argue about. Names rather
  than mentions, so nothing pings, and markdown in a username is escaped.
- **One private reply per person per scope, edited in place.** Ranking five
  photographs is five clicks, and every click used to answer with its own
  ephemeral message — the card scrolled away above a stack of five
  near-identical "Your order:" lines, four of them already wrong, each needing
  dismissing by hand. The first click now sends a message and every click after
  it edits that one.
  Discord has no id for an ephemeral message, so the only way to edit one is
  through the token of the interaction that created it, which is why migration
  0009 stores that token, keyed by the person and by whatever the click belongs
  to. It is good for fifteen minutes; past that, or if they dismissed the
  reply, the edit fails and the click falls back to a fresh message whose token
  becomes the one to edit. The click itself is answered with
  `DEFERRED_UPDATE_MESSAGE` — the buttons are on a public card that must not
  change, and the reply is somewhere else. The hourly tick sweeps rows past the
  fifteen minutes, since a dead token is a stored credential that no longer
  means anything.
  What a click belongs to is a scope string rather than the round or the
  contest, so the ranking round and the caption ballot get this without the
  code knowing what either of them is: their scope is the message their buttons
  are on, and one card is one conversation. The pair vote is the exception, and
  migration 0010 is why the key stopped being the message outright. Five
  cooking matchups at 9am are five messages with one button pair each, so
  keying their replies by message handed a voter five of them — the same stack,
  rearranged rather than avoided. Every pair vote shares one scope instead, and
  the line follows them down the board.
- **The vote reply reads back the whole board.** One message being rewritten
  can only say things that stay true of the lines it replaces, so "Voted 2."
  had to go: it is true of the click and wrong about the four votes before it.
  The reply is now every open matchup this person has voted on and what they
  picked — `Voted: #341 → 2 · #342 → 1. Still open: #343 · #344.` — in the numbers
  printed on the cards and the buttons, which is all a voter has to go on. Only
  their own picks, mind; the channel still sees nothing until the round closes.
- **The result goes out as a new message, not as an edit.** A vote window is a
  day long, so by the time a round shuts, the card people voted on is a day of
  channel traffic above the fold — and Discord shows nothing at all for an
  edit. The reveal used to land silently in the middle of the backlog, and only
  the people who thought to scroll up ever saw who won. The result now gets a
  post of its own, replying to the card, and the card is edited down to a line
  pointing at it: the reply header jumps up to the photographs, the pointer
  jumps back down to the result. Every format does it — matchups, ranking
  rounds, and the caption contest, which needed it most because its ballot was
  already the second of two buried posts.
  The post goes out before the edit. The row is closed by the time either runs
  and cron does not retry, so a failure has to fall on the signposting rather
  than on the reveal; the vote buttons the edit strips are inert anyway,
  because a click is checked against the row and not the message. Discord also
  rations edits to messages over an hour old, which every closing card is, so
  an edit it refuses is parked in `state` and sent on a later tick
  (`src/settle.ts`) rather than stopping the closes behind it. A round
  nobody voted in is the one exception — it is edited in place and gets no
  post, since there is nothing to reveal and a new message to say so would be
  the loudest thing the bot did all day.
- **One post a day: a voting thread and a results thread.**
  Each day puts at most two messages on the channel, each with a thread off
  it, and both go up in the same tick. "Vote — Mon 30 Nov" holds what is open
  to vote on: the day's five matchups and whatever weekly thing is due — the
  place, food or placement round, the caption contest. "Results — Mon 30 Nov"
  holds what just closed: yesterday's matchup and round results, the caption
  contest result, the standings. That is `POST_HOUR_UTC`, 9am, on most days.
  On a day with drinks — the drink matchups' days and `DRINK_ROUND_WEEKDAY`,
  so Thursday and Friday — it is `HAPPY_HOUR_UTC`, 5pm, and everything else
  due that day waits for it; those threads are "Happy hour vote" and "Happy
  hour results". `src/posting.ts` works the week out, once a tick, since which
  days have drinks depends on the drink catalog. Each channel message is rewritten when its thread grows, so it
  always lists what is inside: "5 matchups and the place round.", "5 results
  and the standings." The Scrandle is the one other channel post, with a
  thread of its own for scores. The banners ("Vote" in blue, "Results" in
  green, with morning or happy hour and the date) are rendered by
  `app/api/scrandle/banner` like any other card and ride on the message the
  thread hangs off; one that does not render leaves the text headline alone.
  Inside a thread, the first post of each topic starts with a `###` heading
  ("🍳 Today's cooking", "🏅 Place round", "✍️ Caption contest") so the change
  of topic stands out; it is part of that post rather than a post of its own,
  which would cost a subrequest per topic. Results and voting were one thread
  until migration 0015, which made a scroll nobody could find their way
  around; then voting went on the channel floor, which was a dozen channel
  posts a morning; then each half-day had a pair of its own, and a Friday
  drink closing at happy hour on Saturday opened a results thread hours after
  Saturday's morning one. No slot has an hour or a window of its own now:
  every slot names its days, posts with that day's post, and closes with the
  next one, so results and voting always arrive together. Which day's threads
  is decided by the local date (`LOCAL_TIME_ZONE`), so a retry or a
  hand-driven admin post still lands in that day's. The `digests` table
  (migrations 0014 to 0016, keyed by day and kind) is how the
  second post finds the thread the first one opened, and remembers the newest
  post's topic for the headings; a thread is opened by its first post and
  taken down
  if that post fails. See `src/digest.ts`.
  Every row records the thread each of its messages went into (`thread_id` and
  `result_thread_id` on matchups and rounds, migrations 0012 and 0014; three of
  them on contests), because every edit and jump link has to name the thread
  rather than the channel — Discord does not resolve a message through the
  channel it is nested under. Null means the channel floor, which is where
  everything from before the threads still is. Two consequences. A result is
  in a different thread from its card, and a reply only works inside one
  channel, so results carry a "Back to the card" link instead. And a button
  click inside a thread arrives with the thread's id as `channel_id`; the
  interaction handler accepts a click whose channel's `parent_id` is the
  game's channel. The threads ask Discord for a week on the idle timer, the
  longest it offers: the timer counts messages only, a caption contest is
  edited two days after it went up, and an edit into an archived thread is
  refused.
- **The vote log rides on the result post.** It is a second embed under the
  result card rather than a follow-up or a thread, which costs no extra API
  call and no second message. It also means `/admin/repair-card` has to rebuild
  it: a PATCH replaces the embeds it names, so sending only the card would
  quietly delete the log.
- **A closed round lives on two messages**, which is why `matchups`, `rounds`
  and `contests` all carry a `result_message_id` (migration 0007). Repair edits
  whichever one is currently showing the card, and falls back to the original
  for rounds that closed before the result got a post of its own.
- **The cursor advances only after a batch commits**, so a failed tick replays
  cleanly on the next hour. Cron does not retry.
- **Everything closes when the next post is due**, not a fixed span after it
  went up. The week of post hours is the schedule and `closes_at` is derived
  from it — for matchups, rounds, drinks and both phases of the caption
  contest — so a matchup posted off-schedule, by a forced
  `/admin/post-matchup` or after a tick failed, still hands its slot back at
  the right hour. Measuring the window from post time instead lets an off-hour
  post stay open across the next post, and since an open matchup blocks
  posting, that cycle is silently skipped. It also means a vote is open for
  about a day rather than exactly one: sixteen hours from Friday's happy hour
  to Saturday morning, thirty-two from Wednesday morning to Thursday's happy
  hour.
- **One post per named hour**, enforced by comparing slot keys rather than
  elapsed time. An elapsed-time floor has the same cycle-skipping failure: set
  near the cadence, it blocks the scheduled post whenever the previous one was
  early.
- **Cron hours are UTC and ignore DST.** `POST_HOUR_UTC = "15"` is 9am
  Mountain under MDT and 8am under MST — shift to `"16"` in November.
  `HAPPY_HOUR_UTC` is the same story and needs shifting with it. The clock
  lives entirely in these two vars: the cron stays broad and UTC, and ticks on
  the hour.
- **`MATCHUPS_PER_SLOT` matchups at a time**, with a single exception. The
  slot posts that many together and then refuses, even when forced, because a
  sixth live matchup on a slot of five splits the vote the same way a second
  did on a slot of one. The cap counts what is open rather than what was
  posted, so a batch that could not close — a failed tick, a D1 blip — is
  topped back up to five next time instead of being stacked on.

  The exception is a bonus: `?overlap=1` on `/admin/post-matchup`, and the
  place and drink slots, which are meant to run beside the ordinary
  ones. Closing already handles several being open, and a vote carries its
  matchup id on the button, so nothing else needs to know. "Open" here means an
  open *food* matchup, and that word is load-bearing: while it counted drinks,
  a live drink matchup stood in front of the next cooking slot and skipped it —
  the same cycle-skipping bug that closing on the schedule was written to fix,
  arriving from a new direction.
- **The batch is one hour, not one an hour.** Five matchups go up together at
  9am rather than at five times of day, because a matchup closes when the next
  posting hour comes round: spreading them would cut every window to a fifth of
  a day and make voting a matter of being in the channel at the right moment.
  Together on one hour, each of the five stays open until 9am tomorrow.

  The number is a decision about the backlog, and it is worth restating why.
  577 food photographs, 539 of which have never been on the board, refilling at
  about one a day. The Wednesday five comes out of the same pool, so three
  matchups a day spends 6.7 photographs and gains one — a runway of about three
  months before anything repeats. Five spends 10.7 and makes it under two.
  That is a real cost and worth paying: at three a day a photograph still gets
  under three outings a year, and a rating built on that is thin. Nothing here
  runs out — the draw orders by `matches_played`, so an empty backlog simply
  means a second lap — and the second lap is where the standings start to mean
  something.

  Turnout is the thing to watch rather than the catalog. Eight people vote,
  matchups average six votes each, and on 30 August six went up in one day and
  every one of them still took seven votes. Five a day sits inside what that
  day already proved. If that average starts sliding, this is the number to
  turn down.
- **The everyday matchups are cooking, and only cooking.** The everyday draw
  is fixed to `food`. `drink` and `place` are drawn on a slot of their
  own: a five-photo place ranking round on `PLACE_WEEKDAY` (Monday by
  default), drink against drink on `DRINK_WEEKDAY` (Thursday and Friday, which
  makes those days post at happy hour). Each overlaps whatever is open and
  keeps its own slot key so posting one never consumes a food slot. Setting any of the
  `*_WEEKDAY` vars to `"-1"` turns that slot off.

  Drinks shared the everyday slots until they didn't. Both halves of a pair
  have to match category, so whenever the draw's primary came up a cocktail
  the day's cooking matchup was a drinks matchup instead — at a rate nobody
  chose and nobody could predict from the outside.
- **Nine categories, and all but one of them have somewhere to go.** The
  classifier labels `food`, `drink` and `place`, which each have a slot;
  `person`, which has none since the Tuesday person-vs-person bonus was
  retired; and five more — `ingredient`, `pet`, `document`, `screenshot`,
  `other` — which for a long time had none. They were unreachable rather
  than unscheduled: `CATEGORIES` in `matchmaking.ts` gated the draw and none
  of the five were in it.

  The reason was not an oversight. Those photographs are the residue of the
  channel — a receipt, a meme, a shopping haul, somebody's cat — and every
  format up to now asks which of these is better, which is not a question
  anybody can put to two receipts. The caption contest asks a different one,
  and there a baffling photograph is worth more than a good one.
- **The caption contest is the first format where players make something.**
  One photograph goes up on Saturday with a button; the button opens a modal,
  which is the only way Discord will take free text from somebody without
  giving them a message box the whole channel can read. Sunday the captions
  go on the board, shuffled and numbered, and everyone ranks their top three.
  Monday names the winner.

  It is scored with Borda points — 3, 2, 1 — and not with Elo. A caption has
  no rating to carry anywhere: it exists for one photograph and will never
  appear again, so a rating would need a pool to be rated against and there
  is not one. A contest has a winner, which is a different thing.
- **The bot enters its own contest, anonymously.** The classifier already
  wrote a deadpan name for every photograph when it labelled it, and until
  now that line only ever appeared beside its own picture. It goes on the
  board with nothing marking it, and where it placed is the first line of the
  result. It is added when the vote opens rather than when the contest starts,
  so a contest nobody entered can tell "nobody wrote one" from "one person
  did" — below two human captions there is nothing to vote on and the contest
  is abandoned rather than posted.
- **Captions are text in the message, not a rendered card.** Every other
  format composites several photographs into one image and needs Vercel to
  rasterize it. A contest shows one photograph, which R2 already serves at a
  public URL, and a list of sentences, which Discord renders better as text
  than any PNG would — selectable, wrapping, and legible on a phone. So there
  is nothing here that can fail to render, and no `repair-card` path.
- **A contest's ballot is capped at three; a ranking round's is not.** The
  round wants every comparison it can get, because each one is an Elo update.
  A contest can carry ten captions and ranking all ten is a chore that would
  collect fewer ballots rather than better ones. Ranking your own is allowed:
  it costs one of your three, which is its own disincentive, and the reveal
  names every ballot — the same bargain the pair matchup makes with
  self-votes.
- **How often drinks post is computed, not configured.** `DRINK_WEEKDAY` is
  normally left at `"auto"`, which asks the catalog. A fixed weekly day is
  wrong in both directions: six drinks and a weekly post shows the same two
  every month, eighty drinks and a weekly post never gets through them. So
  the cadence aims at a constant **sweep** — the time it takes for every
  drink to have been on the board once. A matchup uses two, so a sweep is
  `ceil(count / 2)` posts, and a four-week sweep wants a quarter of that a
  week: roughly one matchup a week per eight drinks, clamped between one and
  seven. They are packed onto two happy hours rather than spread one a day:
  eight drinks is one on Thursday, sixteen is one Thursday and one Friday,
  fifty-two is four Thursday and three Friday. Every drink closes with the
  next day's post, so drinks never reach a Monday — spread out, it was a daily
  thread for one card, and Monday carried Sunday's result too. Below two drinks, or two people with a drink, there is no schedule at
  all — a matchup never pits someone against himself, so no pair exists to
  draw. An explicit comma-separated list overrides the whole thing, one matchup
  on each listed day.
- **Places are ranked, not paired.** Five places go up on one card and each
  voter clicks them in the order they like them, best first. A pair asks the
  wrong question of places — two holiday snaps side by side is close to a coin
  toss — while five in an order is a real opinion and gets four comparisons out
  of what used to be one. It runs once a week rather than the twice the pair
  round did, because it eats five photos instead of two.
- **A partial ballot counts.** Click one and wander off and that is a valid
  vote: whatever you ranked beat everything you did not, and the ones you left
  say nothing about each other. Demanding all five would collect fewer opinions
  than the one-click matchup it replaced, not more. `Start over` clears a
  ballot; there is deliberately no undo of a single pick, because what that
  should do to the picks after it is a worse interface than starting again.
- **A ranking round is scored as the round-robin it already is.** Every pair
  inside it is an ordinary matchup with its own vote split, against the ratings
  as they stood when the round opened, and a photograph's whole card is one
  Glicko rating period — the four comparisons it appears in, resolved together
  and applied once, so the answer cannot depend on the order the pairs are
  walked in. A round is one match played, not four; the rotation counts rounds.

  Four comparisons do not move a rating four times as far as one. The prior
  term damps them to about three and a half, and the round leaves the
  photograph on a tighter deviation so the round after moves it less. That is
  what replaced dividing `K` by `n-1` — the same worry, that one weekly bonus
  would outweigh the week it sits in, answered by the arithmetic rather than by
  hand.
- **Ratings carry a deviation.** Every photograph has an `rd` alongside its
  `elo`: how unsure the game is of that rating, in rating points. It opens at
  250, narrows as results come in, and floors at 60.

  The fixed `K` of 24 it replaced could not work here, and the numbers say so
  plainly. The everyday pool is 577 photographs and about 10.7 go on the board
  a day counting the weekly five, so a sweep takes under two months and a
  photograph gets about seven outings a year. At `K` 24 a photograph that
  belongs 300 points above the opening rating gains about eight points the
  first time it wins — thirty-five games to arrive, which even at seven a year
  is five years. Every rating in the table was 1500 plus a coin toss
  and would have stayed that way. Under Glicko the same photograph is where it
  belongs inside a handful of games.

  The floor is picked so that two settled photographs meeting produce an
  effective `K` near 20, which is close enough to the old 24 that nothing with
  a history behind it behaves differently. The change is meant to be felt at
  the new end of the catalog and nowhere else.

  Two departures from Glicko as written. There is no volatility term — that is
  Glicko-2, and it models a competitor's true strength drifting over time,
  which a photograph's does not; it is the same photograph. And the deviation
  is never inflated back between games for the same reason: a photograph that
  last played three months ago is exactly as well understood as it was then.
  Inflating it would be ruinous at this cadence anyway, since everything is
  inactive almost all of the time, and it would hand back the noise this
  replaced.

  One consequence worth knowing: ratings are no longer zero-sum. The side with
  the wider deviation moves further, which is the whole point — a newcomer
  beating a veteran teaches us far more about the newcomer than the veteran.
  Across a settled catalog the movements still cancel to within rounding, and
  the harnesses check that rather than an identity that no longer holds.
- **The placement round seeds the week's new cooking.** Thursday, up to five
  photographs posted in the last fortnight that nobody has voted on yet, ranked
  on one card.

  The everyday rotation does already put unplayed photographs first, and that
  is not the same thing as putting *new* ones first. 539 of the 577 in the pool
  have never played and the pick among them is random, so something posted on
  Tuesday joins the back of a queue about two months deep. The fresh slot
  fires on one primary in four and helps, but it draws one photograph at a
  time; this draws the week, and a card is four comparisons per photograph
  rather than one.

  It is the deviation that makes it worth doing. Five newcomers at their widest
  deviation judged against each other means one card can separate them by 500
  rating points; the identical card on settled ratings moves them 73. Under the
  fixed `K` it was worth twelve points a head and everything stayed at 1500.

  Below three new photographs it posts a pair instead — the two of them if they
  came from different people, otherwise the newest against the catalog — and
  below one it posts nothing and does not claim the slot. A quiet week is the
  normal case, not the edge one.

  The per-poster rule here is a preference rather than the place round's hard
  cap. The place round draws from the whole catalog and always has more to
  reach for; a week's new cooking might be four dishes from one person who had
  people over on Saturday, and refusing to rank those is refusing to seed them
  at all.
- **A placement pair is marked a bonus, in a column.** Which matchups are
  bonuses used to be worked out from the category: the everyday draw is food
  and nothing else, so a matchup holding anything else could only have been a
  bonus. The placement slot breaks that — it draws food, and falls back to a
  pair. Such a pair would have counted as the day's cooking matchup and blacked
  out the next slot for a full day, which is the exact cycle-skipping the
  one-at-a-time rule exists to prevent. Migration 0008 adds `matchups.bonus`
  and backfills it from the category, so the inference it replaces still holds
  for every row written before it.
- **Places do not count toward chef standings**, and neither do people. They
  earn an Elo like any other photo, but averaging a holiday snap or a group
  shot into someone's cooking record would rate them on the wrong thing. The
  themed food and drink rounds are the other way about: those *are* the
  categories the standings average, so winning one moves a cook up the table
  exactly as winning a matchup does.
- **Kinds: what a photograph is, one level below the category.** `category`
  answers what a photo may play against — food with food, drink with drink —
  and that is all a pair needs, because a pair can be drawn to be comparable.
  Five cannot. An ungrouped five drawn from food at large is a lasagne, a
  fry-up, a cheeseboard, a taco and a bowl of ramen, and what people rank there
  is which meal they fancy rather than which plate is better.

  So the classifier writes a `kind` alongside the category, in the same call,
  and the weekly fives are built around one of them: five pastas, five steaks,
  five beers. The list is closed and deliberately coarse — twenty-one kinds of
  food, seven of drink, and `other` — because a free-text kind fragments on
  contact with a channel. "Pasta", "spaghetti", "pasta bake" and "carbonara"
  are four groups of one, and a themed round needs three of something. See
  `kinds.ts`, which is also where the classifier's prompt for them is built,
  so the enum and the description it is chosen from cannot drift apart.

  Only food and drink have kinds. A pet or a receipt is only ever a caption
  prompt, and bucketing those would be labelling something nothing will draw on.
- **A kind is eligible when it can fill a card by itself.** Three photographs
  that are not already live, from at least two people — which are the ballot
  draw's own rules stated one step ahead of it rather than new ones, so a kind
  that qualifies always yields a postable round and never has to be tried and
  discarded. The per-poster cap is why the second condition is there: a kind
  that is one person's collection can only ever put two on the card however
  deep it goes.

  Among the eligible, the pick is the rotation the rest of the game runs on —
  the kind holding the least-played photographs goes first, which early on,
  when everything is unplayed, quietly favours the kinds deep enough to fill
  all five slots.
- **A themed round falls back to a mixed one rather than skipping the week.**
  A slot that fires only once the catalog is deep enough is a weekly post that
  does not appear for months, and the mixed five is what the place round has
  always been. The card says which it got: "rank the pasta" when it found a
  theme, "rank the plates" when it did not.
- **Kinds are backfilled by the classifier, not by a migration.** Every
  photograph already in the catalog has a category and no kind, so the pending
  query takes "labelled, but not to this depth" as work — and sorts it behind
  the photographs that have no category at all, which are the ones that cannot
  play until they are labelled. Twenty an hour drains a thousand-dish backlog
  in a couple of days, during which the themed rounds have progressively more
  to choose from and the rest of the game is untouched.

  The write is a `COALESCE` rather than an assignment, for the rows that are
  only there for the kind: overwriting a category under an open matchup is a
  pair that no longer shares one, and overwriting a name is a photograph the
  channel has already seen renaming itself.
- **Cards crop on the food, not the middle of the frame.** Every card cuts its
  photographs to a wide tile, and the cut used to be the centre of the frame —
  which on a tall phone photo of a plate at the end of a table is the table,
  with the plate off the bottom. The renderer draws with satori, which accepts
  `object-position` and then ignores it, so nothing about the layout could
  move the crop.

  So the classifier, which already looks at every photograph, also boxes what
  the photo is *of* — the plate, the glass, the person, the dog, the whole
  frame for a place — and the centre of that box is stored as a focal point
  (`focus_x`/`focus_y`, fractions of the frame). The Worker puts it in the
  signed payload beside the name, and the render endpoints cut the tile
  themselves with sharp, centred on it, before satori sees the image. A point
  is all a cover crop can use: the window is always the full width or the
  full height, so the only decision is where along the other axis it sits.

  It is one more field in the same vision call, not a second call, so a new
  photograph costs nothing extra. Everything already in the catalog needs one
  pass more, which the classifier treats as its third tier of pending work —
  behind unlabelled photographs and behind missing kinds, since a dish with no
  focal point is on the cards already, just cropped the old way. Until its
  turn comes the render falls back to sharp's attention crop, which scores
  regions on detail, saturation and skin: a fair guess at where the food is
  and a better one than the middle. A box the model fails to draw becomes the
  centre of the frame rather than a null, so the row leaves the queue instead
  of coming back every tick on a call that succeeded. Hurry the backfill with
  `/admin/classify?limit=20` in a loop; it reports `remaining`.

  Handing satori a tile-sized JPEG rather than a multi-megapixel original also
  takes most of the rasterizing out of a render, which is where the seconds
  went.
- **The draw is a rotation.** Both halves of a pair come off the least-played
  end of the pool, in every category, so the whole catalog plays once before
  anything plays twice and then again before anything plays three times. Within
  a play count the pick is random. Rating still shapes the pairing — the Elo
  band and the every-fifth deliberate mismatch both still apply — but only as a
  tiebreak between dishes on the same count, never as a reason to reach past one
  that has played less. That is a preference rather than a gate: the draw spills
  into the next count on its own when the least-played dishes are all one
  person's or have all been paired recently. It also means the deliberate
  mismatch has nothing to find while the unplayed backlog is being swept, since
  every dish in it is still on the opening rating.
- **Recency gets a share of the draw, not the front of it.** Every fourth
  primary is reserved for something posted in the last fortnight that has never
  played, so new cooking reaches the board quickly; the other three are drawn
  from the unplayed catalog at large. That slot used to fire unconditionally,
  which reads as a rotation rule only if the backlog eventually empties — and
  at two matchups a day against hundreds of photos it never does. Every primary
  came from the last fortnight and the rest of the catalog was unreachable.
- **Two photos from the same person never meet.** Matchmaking excludes the
  primary's own poster when drawing the opponent, in every category — a matchup
  between two of your own shots is not something anyone can take a side on. If a
  category holds only one person's photos, that draw is skipped rather than
  bent.

## Usage limits

Everything here runs on free plans, and two of their limits shape the design.
Check this before raising a cadence or adding something that shows photographs.

| Limit | Plan | What spends it here |
| --- | --- | --- |
| 5,000 image transformations a month | Vercel Hobby, site-wide | Nothing in Scrandle. See below. |
| 10ms CPU per invocation | Workers Free | Every tick. It is why cards are rendered on Vercel. |
| 50 subrequests per invocation | Workers Free | Ingest downloads, classifier calls, Discord posts, card renders, six compress calls. |
| 10 GB stored | R2 free tier | Every photograph in the catalog. See below. |

**Bucket storage.** The bucket used to hold every photograph as the phone made
it. Twenty sampled from the live catalog on 4 October 2026 averaged 1.67 MB,
the largest 9.8 MB, which puts a thousand photographs somewhere under 2 GB of
the 10 and growing with every dinner. It now holds a web-sized copy instead —
those same twenty came to 209 KB each, an eighth of the size. See **The bucket
keeps a web-sized copy, not the original**.

**Image transformations.** Next's image optimizer makes a separate copy of a
photograph for every screen width that asks, and each copy is one
transformation. The allowance is shared with the rest of the site, and going
over does not cost money, it breaks things: new images answer 402 and show
their alt text until the window rolls over, everywhere. The card grids in
tutor-helper and token-helper and the hero images in dota-randomizer used to
spend it too — a deck search is hundreds of distinct cards — and are now
`unoptimized`, since Scryfall and Valve already serve them at a sensible size.
What still goes through the optimizer is the handful of the site's own static
images.

The weekly game first shipped on the optimizer. Twenty photographs a puzzle at
five or six widths each was an estimated tenth of the allowance a month at one
puzzle a week, and most of it at one a day. So the game's photographs go
through `/api/scrandle/plate/<hash>.jpg` instead (`app/api/scrandle/plate`):
one 960px JPEG per photograph, the same for every screen, cached by the CDN
for a year, and rendered with `unoptimized` so the optimizer never sees it.
That costs a function run per photograph rather than a transformation, which
is a different and much larger allowance.

Anything new that shows bucket photographs on the site should use that route
rather than a bare `next/image`. Vercel's dashboard has the live count under
Usage → Image Optimization.

**How often the weekly game can reset** is therefore not an image question any
more. What limits it is the catalog — a puzzle spends twenty voted-on plates,
and once the backlog has been swept the pool grows by about one a day — and
the channel, which gets a bot post per reset. It runs twice a week, which is
comfortable on both; daily would repeat plates about monthly.

## Worth verifying before scaling the per-tick cap

`MAX_IMAGES_PER_TICK` is 15, sized against the 50-subrequest limit on Workers
Free. Confirm whether D1 and R2 binding calls also count against that limit —
if they do, the effective ceiling is lower than it looks.
