-- Nexora Cloud v0.5.0 — Library member identity (migration 3)
-- Additive only. Does not alter or delete the existing project control-plane schema.
CREATE TABLE IF NOT EXISTS library_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 100),
  username TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-z][a-z0-9]{3,23}$'),
  whatsapp_e164 TEXT NOT NULL UNIQUE CHECK (whatsapp_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  birth_date DATE NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_mime TEXT CHECK (avatar_mime IN ('image/jpeg','image/png','image/webp')),
  avatar_bytes BYTEA,
  whatsapp_verified_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('pending_verification','active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_library_members_status ON library_members(status);
CREATE TABLE IF NOT EXISTS library_member_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES library_members(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_library_member_sessions_member ON library_member_sessions(member_id);
CREATE INDEX IF NOT EXISTS idx_library_member_sessions_expiry ON library_member_sessions(expires_at);
CREATE TABLE IF NOT EXISTS library_member_otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES library_members(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_library_member_otp_member ON library_member_otp_challenges(member_id, created_at DESC);
CREATE TABLE IF NOT EXISTS library_member_auth_events (
  id BIGSERIAL PRIMARY KEY,
  subject_hash TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('register','login','otp_request','otp_verify')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_library_member_auth_events_subject ON library_member_auth_events(subject_hash, event_type, created_at DESC);
CREATE TABLE IF NOT EXISTS library_social_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES library_members(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  media_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_library_social_posts_created ON library_social_posts(created_at DESC);
CREATE TABLE IF NOT EXISTS library_social_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES library_social_posts(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES library_members(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS library_social_reactions (
  post_id UUID NOT NULL REFERENCES library_social_posts(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES library_members(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL DEFAULT 'like' CHECK (reaction = 'like'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(post_id, member_id)
);
