-- Prénom donné à l'Agent (facultatif) : il se présente ainsi au premier message plutôt que de rester anonyme.
ALTER TABLE agent_settings ADD COLUMN IF NOT EXISTS agent_name text;
