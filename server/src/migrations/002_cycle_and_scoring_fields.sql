ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS cycle INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS current_over INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_seq INT NOT NULL DEFAULT 0;

ALTER TABLE balls
  ADD COLUMN IF NOT EXISTS cycle INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS non_striker TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS player_out TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_seq
  ON balls (match_id, cycle, seq);

ALTER TABLE predictions
  ADD COLUMN IF NOT EXISTS cycle INT NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'predictions_match_id_user_id_innings_over_number_key'
  ) THEN
    ALTER TABLE predictions
      DROP CONSTRAINT predictions_match_id_user_id_innings_over_number_key;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'predictions_match_id_user_id_cycle_innings_over_number_key'
  ) THEN
    ALTER TABLE predictions
      ADD CONSTRAINT predictions_match_id_user_id_cycle_innings_over_number_key
      UNIQUE (match_id, user_id, cycle, innings, over_number);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS commentary_cache (
  ball_hash TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE innings_summaries
  ADD COLUMN IF NOT EXISTS cycle INT NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'innings_summaries_match_id_innings_key'
  ) THEN
    ALTER TABLE innings_summaries
      DROP CONSTRAINT innings_summaries_match_id_innings_key;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'innings_summaries_match_id_cycle_innings_key'
  ) THEN
    ALTER TABLE innings_summaries
      ADD CONSTRAINT innings_summaries_match_id_cycle_innings_key
      UNIQUE (match_id, cycle, innings);
  END IF;
END $$;
