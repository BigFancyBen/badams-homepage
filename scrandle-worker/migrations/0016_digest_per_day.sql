-- One voting thread and one results thread a day, rather than one of each per
-- half-day.
--
-- The day now posts once — in the morning, or at happy hour on a day with
-- drinks — and every vote closes with the next day's post, so there is nothing
-- left to put in a second pair of threads. `slot` leaves the key and stays as
-- a column: it is when the day's thread opened, which is what names it
-- ("Vote" or "Happy hour vote") and picks its banner.
--
-- Rows are carried rather than dropped, so today's threads keep their
-- headlines if this lands mid-day. Where a day had both halves, the one with a
-- thread wins, then the later one.

CREATE TABLE digests_by_day (
  day TEXT NOT NULL,                -- local date, YYYY-MM-DD
  slot TEXT NOT NULL,               -- 'morning' | 'evening': when it opened
  kind TEXT NOT NULL,               -- 'results' | 'voting'
  thread_id TEXT NOT NULL,
  starter_message_id TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
  shown INTEGER NOT NULL DEFAULT 0, -- how many of items the headline lists
  last_section TEXT,                -- heading of the newest post's topic
  created_at INTEGER NOT NULL,
  PRIMARY KEY (day, kind)
);

INSERT OR IGNORE INTO digests_by_day
  (day, slot, kind, thread_id, starter_message_id, items, shown, last_section, created_at)
SELECT day, slot, kind, thread_id, starter_message_id, items, shown, last_section, created_at
FROM digests
ORDER BY (thread_id != '') DESC, created_at DESC;

DROP TABLE digests;

ALTER TABLE digests_by_day RENAME TO digests;
