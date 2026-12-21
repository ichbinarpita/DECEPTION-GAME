-- DECEPTION v2.0 — Event-Sourced & Hardened PostgreSQL Schema (Section 10)
-- Sensitive match state (hidden roles and server-only clue audit records) is
-- strictly isolated from public room metadata.

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  display_name VARCHAR(64) NOT NULL,
  email VARCHAR(255) UNIQUE,
  auth_provider VARCHAR(32) NOT NULL DEFAULT 'guest',
  is_guest BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  avatar_id VARCHAR(64) NOT NULL DEFAULT 'default_agent',
  title_badge VARCHAR(64),
  xp INTEGER NOT NULL DEFAULT 0,
  level SMALLINT NOT NULL DEFAULT 1,
  rank_title VARCHAR(32) NOT NULL DEFAULT 'Rookie',
  medals_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cosmetics_json JSONB NOT NULL DEFAULT '{"headgear":"NONE","visorTint":"CYAN"}'::jsonb,
  accessibility_prefs JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_profiles_xp ON profiles(xp DESC);

CREATE TABLE IF NOT EXISTS rooms (
  id UUID PRIMARY KEY,
  room_code CHAR(6) NOT NULL UNIQUE,
  host_user_id UUID NOT NULL REFERENCES users(id),
  preset VARCHAR(32) NOT NULL DEFAULT 'STANDARD',
  max_players SMALLINT NOT NULL DEFAULT 8 CHECK (max_players BETWEEN 4 AND 8),
  status VARCHAR(32) NOT NULL DEFAULT 'LOBBY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rooms_code ON rooms(room_code);
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);

CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY,
  room_id UUID REFERENCES rooms(id) ON DELETE SET NULL,
  scenario_id VARCHAR(64) NOT NULL DEFAULT 'last_facility',
  preset VARCHAR(32) NOT NULL DEFAULT 'STANDARD',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  winning_team VARCHAR(16),
  win_reason VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_matches_room ON matches(room_id);

-- SERVER-ONLY during live match; exposed only on phase === 'ENDED' reveal & history
-- user_id is VARCHAR(64) so both UUID human users and AI bot IDs (bot_xxxxxxxx) persist cleanly
CREATE TABLE IF NOT EXISTS match_players (
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id VARCHAR(64) NOT NULL,
  role_id VARCHAR(32) NOT NULL,
  team VARCHAR(16) NOT NULL,
  final_contained BOOLEAN NOT NULL DEFAULT FALSE,
  award_title VARCHAR(64),
  result VARCHAR(16),
  PRIMARY KEY (match_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_match_players_user ON match_players(user_id);

-- Append-only Ground Truth ledger powering reconnect recovery, audits & Truth Timeline
CREATE TABLE IF NOT EXISTS ground_truth_events (
  id UUID PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  round SMALLINT NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  actor_id VARCHAR(64) NOT NULL,
  room_id VARCHAR(16),
  door_id VARCHAR(8),
  meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ts TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gt_events_match_seq ON ground_truth_events(match_id, seq);

-- Full provenance & forgery audit record; NEVER queried directly by client APIs
CREATE TABLE IF NOT EXISTS server_clues (
  clue_id VARCHAR(64) PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  source_event_id VARCHAR(64) NOT NULL,
  true_type VARCHAR(16) NOT NULL,
  forged_by VARCHAR(64),
  original_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  projected_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_server_clues_match ON server_clues(match_id);

-- Unique constraint prevents duplicate voting at database level
CREATE TABLE IF NOT EXISTS votes (
  id UUID PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round SMALLINT NOT NULL,
  voter_id VARCHAR(64) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_votes_match_round_voter UNIQUE (match_id, round, voter_id)
);

CREATE INDEX IF NOT EXISTS idx_votes_match_round ON votes(match_id, round);

CREATE TABLE IF NOT EXISTS daily_cases (
  case_date DATE PRIMARY KEY,
  seed_json JSONB NOT NULL,
  solution_actor VARCHAR(64) NOT NULL,
  completion_count INTEGER NOT NULL DEFAULT 0,
  solve_rate NUMERIC(5, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS moderation_reports (
  id UUID PRIMARY KEY,
  reporter_id UUID NOT NULL REFERENCES users(id),
  reported_user_id VARCHAR(64) NOT NULL,
  match_id UUID REFERENCES matches(id) ON DELETE SET NULL,
  category VARCHAR(32) NOT NULL,
  chat_excerpt TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mod_reports_status ON moderation_reports(status);
