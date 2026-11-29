-- Two posts a day, at most.
--
-- The threads in 0012 took the 9am cards and their results off the channel
-- floor, but everything else still went up as a post of its own: the ranking
-- rounds and their results, the caption contest's three posts, the drink
-- matchup and its result, the standings, the Scrandle. On a busy day that was
-- seven or eight bot posts in a channel that exists for people's dinner.
--
-- Now every post goes into one of two threads a day — a morning one and a
-- happy-hour one — each hung off a single channel message whose text lists
-- what is inside. `digests` is how the second post of a slot finds the thread
-- the first one opened, across modules and across ticks.
--
-- `items` is the list of things posted into it, in order, and what the
-- headline is rebuilt from at the end of each tick. `shown` is how many of
-- them the headline already lists, so only a thread that changed is edited.

CREATE TABLE digests (
  day TEXT NOT NULL,                -- local date, YYYY-MM-DD
  slot TEXT NOT NULL,               -- 'morning' | 'evening'
  thread_id TEXT NOT NULL,
  starter_message_id TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
  shown INTEGER NOT NULL DEFAULT 0, -- how many of items the headline lists
  created_at INTEGER NOT NULL,
  PRIMARY KEY (day, slot)
);

-- Rounds and contests now live in threads too, so every later edit and jump
-- link has to know which channel each of their messages is in — the same
-- reason matchups grew thread_id and result_thread_id in 0012. Null means the
-- channel floor: everything posted before this.
ALTER TABLE rounds ADD COLUMN thread_id TEXT;
ALTER TABLE rounds ADD COLUMN result_thread_id TEXT;

ALTER TABLE contests ADD COLUMN submit_thread_id TEXT;
ALTER TABLE contests ADD COLUMN vote_thread_id TEXT;
ALTER TABLE contests ADD COLUMN result_thread_id TEXT;
