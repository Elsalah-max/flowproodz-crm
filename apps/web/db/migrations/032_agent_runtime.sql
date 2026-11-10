-- Agent au travail : réglages (autonomie), discussions avec l'équipe, actions à valider, consommation.
CREATE TABLE IF NOT EXISTS agent_settings (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  -- Répond-il aux clients dans l'Inbox ?
  inbox_enabled boolean NOT NULL DEFAULT false,
  -- manual : propose seulement à la demande ; validation : prépare chaque réponse, un humain l'envoie ; auto : envoie seul
  reply_mode text NOT NULL DEFAULT 'validation',
  -- Automatique seulement en dehors des heures de bureau (sinon : à valider).
  off_hours_only boolean NOT NULL DEFAULT false,
  office_start text NOT NULL DEFAULT '08:30',
  office_end text NOT NULL DEFAULT '18:00',
  office_days jsonb NOT NULL DEFAULT '[1,2,3,4,5,6]',
  -- Réponses automatiques de suite dans une conversation avant de passer la main.
  max_auto_replies integer NOT NULL DEFAULT 3,
  updated_at timestamp NOT NULL DEFAULT now()
);

-- Limite mensuelle d'appels à l'Agent par espace (réglée dans l'Administration).
ALTER TABLE organization ADD COLUMN IF NOT EXISTS agent_quota integer NOT NULL DEFAULT 500;

CREATE TABLE IF NOT EXISTS agent_usage (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  kind text NOT NULL,
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cache_read_tokens integer NOT NULL DEFAULT 0,
  cache_write_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(12,6) NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_usage_org_idx ON agent_usage (organization_id, created_at);

CREATE TABLE IF NOT EXISTS agent_chat (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id text REFERENCES "user"(id) ON DELETE CASCADE,
  title text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_chat_user_idx ON agent_chat (organization_id, user_id, updated_at);

CREATE TABLE IF NOT EXISTS agent_chat_message (
  id text PRIMARY KEY,
  chat_id text NOT NULL REFERENCES agent_chat(id) ON DELETE CASCADE,
  role text NOT NULL,
  content text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_chat_message_idx ON agent_chat_message (chat_id, created_at);

-- Action préparée par l'Agent : exécutée seulement après validation (ou tout de suite en mode automatique).
CREATE TABLE IF NOT EXISTS agent_action (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  source text NOT NULL,
  chat_id text REFERENCES agent_chat(id) ON DELETE CASCADE,
  conversation_id text REFERENCES conversation(id) ON DELETE CASCADE,
  kind text NOT NULL,
  payload jsonb NOT NULL,
  summary text NOT NULL,
  -- pending, done, cancelled, failed
  status text NOT NULL DEFAULT 'pending',
  result text,
  decided_by text REFERENCES "user"(id) ON DELETE SET NULL,
  decided_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_action_org_idx ON agent_action (organization_id, status, created_at);

-- Conversation : Agent mis en pause par un humain, et réponses automatiques de suite.
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS agent_paused boolean NOT NULL DEFAULT false;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS agent_streak integer NOT NULL DEFAULT 0;
-- Message écrit par l'Agent.
ALTER TABLE message ADD COLUMN IF NOT EXISTS by_agent boolean NOT NULL DEFAULT false;
