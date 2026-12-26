/**
 * Closes five matchups while the mock Discord refuses edits to old messages,
 * the way the real one does when a morning's closes use up the ration.
 *
 * Every matchup has to close and every result has to post regardless, and the
 * card edits that were refused have to arrive on a later tick.
 *
 * Needs the mock and the worker running — see the matchmaking section of the
 * README.
 */
const DB = "00000000-0000-0000-0000-000000000000";
const WORKER = process.env.SCRANDLE_WORKER_URL ?? "http://127.0.0.1:8787";
const MOCK = `http://127.0.0.1:${process.env.MOCK_DISCORD_PORT ?? 9911}`;
const API = `${WORKER}/cdn-cgi/local/explorer/api`;
const SECRET = process.env.BACKFILL_SECRET ?? "dev-only-backfill-secret";
const MATCHUPS = 5;

async function sql(statement) {
  const response = await fetch(`${API}/d1/database/${DB}/raw`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sql: statement }),
  });
  const json = await response.json();
  if (!json.success) throw new Error(JSON.stringify(json.errors));
  const { columns = [], rows = [] } = json.result.at(-1).results ?? {};
  return rows.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
}

let failures = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}` +
      (ok ? "" : `\n      got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`)
  );
  if (!ok) failures++;
};

/** The next `count` edits are refused with Discord's 30046. */
const refuseEdits = (count) =>
  fetch(`${MOCK}/__refuse-edits/${count}`, { method: "POST" });
const landedEdits = async () => (await fetch(`${MOCK}/__edits`)).json();
const parked = async () =>
  (await sql("SELECT COUNT(*) AS n FROM state WHERE key LIKE 'parked_edit:%'"))[0].n;

async function admin(path) {
  const response = await fetch(`${WORKER}${path}`, {
    headers: { authorization: `Bearer ${SECRET}` },
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${path} → ${response.status}: ${body}`);
  return JSON.parse(body);
}

await sql(
  "DELETE FROM contest_votes; DELETE FROM contest_entries; DELETE FROM contests; " +
    "DELETE FROM round_votes; DELETE FROM round_entries; DELETE FROM rounds; " +
    "DELETE FROM votes; DELETE FROM matchups; DELETE FROM dishes; " +
    "DELETE FROM players; DELETE FROM digests; DELETE FROM state;"
);
const chefs = [1, 2, 3, 4];
await sql(
  "INSERT INTO players (discord_id, username, first_seen) VALUES " +
    chefs.map((c) => `('u${c}','chef${c}',0)`).join(",")
);
await sql(
  "INSERT INTO dishes (discord_message_id, attachment_id, poster_discord_id, r2_key, " +
    "sha256, posted_at, ingested_at, category) VALUES " +
    Array.from(
      { length: 20 },
      (_, i) => `('m${i}','a${i}','u${chefs[i % 4]}','dishes/${i}.jpg','h${i}',${i + 1},${i + 1},'food')`
    ).join(",")
);

await admin(`/admin/post-matchup?count=${MATCHUPS}`);
await sql(
  "INSERT INTO votes (matchup_id, voter_discord_id, picked_dish_id, voted_at) " +
    "SELECT id, 'voter', dish_a_id, 0 FROM matchups WHERE status = 'open'"
);
const cards = (await sql("SELECT message_id FROM matchups")).map((m) => m.message_id).sort();
check("five matchups went up", cards.length, MATCHUPS);

await refuseEdits(1000);
const report = await admin("/admin/close-matchup");
check("every matchup closes while edits are refused", report.closed, MATCHUPS);
check(
  "every result is posted",
  (await sql("SELECT COUNT(*) AS n FROM matchups WHERE result_message_id IS NOT NULL"))[0].n,
  MATCHUPS
);
check("every card edit is parked", await parked(), MATCHUPS);

const before = (await landedEdits()).length;
await fetch(`${WORKER}/cdn-cgi/handler/scheduled`);
check("a tick that is still refused keeps them all", await parked(), MATCHUPS);

await refuseEdits(0);
await fetch(`${WORKER}/cdn-cgi/handler/scheduled`);
check("the next tick clears them", await parked(), 0);
const edited = (await landedEdits()).slice(before).filter((id) => cards.includes(id));
check("and every card was edited", edited.sort(), cards);

console.log(failures === 0 ? "\nall pass" : `\n${failures} failing`);
process.exit(failures ? 1 : 0);
