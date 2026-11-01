-- Le CRM est vendu sans intelligence artificielle : on retire les tables de l'ancien module d'agent (si elles existent).
DROP TABLE IF EXISTS ai_prepared_email;
DROP TABLE IF EXISTS ai_chat_message;
DROP TABLE IF EXISTS ai_mission;
DROP TABLE IF EXISTS ai_agent_draft;
DROP TABLE IF EXISTS ai_agent_settings;
DROP TABLE IF EXISTS ai_knowledge_doc;
ALTER TABLE message DROP COLUMN IF EXISTS ai;
