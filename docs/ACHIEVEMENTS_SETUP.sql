-- Optional Supabase persistence table for Payanam Rider Achievements & Featured Badges
-- Note: The backend automatically computes achievements from trips/rides/messages
-- and falls back to local storage if this table is not yet created.

CREATE TABLE IF NOT EXISTS user_achievements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (user_id, achievement_id)
);

CREATE INDEX IF NOT EXISTS idx_user_achievements_user_id
  ON user_achievements (user_id);

ALTER TABLE user_achievements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view all rider achievements" ON user_achievements;
CREATE POLICY "Users can view all rider achievements"
  ON user_achievements FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Users can manage own achievements" ON user_achievements;
CREATE POLICY "Users can manage own achievements"
  ON user_achievements FOR ALL
  USING (auth.uid() = user_id);
