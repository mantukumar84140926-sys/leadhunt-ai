-- Account-based authentication for LeadHut AI.
CREATE TABLE IF NOT EXISTS workspace_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_users_email_lower_uidx ON workspace_users (lower(email));
ALTER TABLE workspace_sessions ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES workspace_users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS workspace_sessions_user_id_idx ON workspace_sessions(user_id) WHERE user_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS auth_login_attempts (
  id bigserial PRIMARY KEY,
  email_hash text NOT NULL,
  ip_hash text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_login_attempts_lookup_idx ON auth_login_attempts(email_hash, ip_hash, attempted_at DESC);
