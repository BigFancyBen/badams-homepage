-- Results in a thread, voting on the channel floor.
--
-- 0014 put everything a half-day posts into one thread, and on a busy morning
-- that was a long scroll with the day's results, the new cards, a round, the
-- caption contest and the Scrandle all run together — and the photographs
-- people were meant to vote on were hidden behind a click. Now results and
-- standings go into a results thread, and anything open to vote on goes on
-- the channel floor.
--
-- `kind` joins the key: 'results' rows are threads, 'voting' rows have no
-- thread (empty ids) and exist for `last_section`. That is the topic of the
-- newest post, so the first post of a new topic can carry a heading.
--
-- The old rows are dropped rather than carried: their headlines are already
-- written, and the only thing that reads them is the next post of the same
-- half-day, which now opens the new threads instead.

DROP TABLE digests;

CREATE TABLE digests (
  day TEXT NOT NULL,                -- local date, YYYY-MM-DD
  slot TEXT NOT NULL,               -- 'morning' | 'evening'
  kind TEXT NOT NULL,               -- 'results' | 'voting'
  thread_id TEXT NOT NULL,
  starter_message_id TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
  shown INTEGER NOT NULL DEFAULT 0, -- how many of items the headline lists
  last_section TEXT,                -- heading of the newest post's topic
  created_at INTEGER NOT NULL,
  PRIMARY KEY (day, slot, kind)
);
