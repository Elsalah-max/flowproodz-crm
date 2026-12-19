-- CONFIGURATION CONVERSATIONNELLE DE L'AGENT : l'Agent pose les questions et remplit la fiche à la place du client.
-- Le formulaire existant reste la référence : la conversation et le formulaire écrivent dans la MÊME configuration structurée
-- (agent_profile.answers / sector / tone / languages / offers / faq), et tout ce qui est ajouté ici ne fait que l'enrichir.
-- Aucun champ existant n'est modifié ni supprimé : les colonnes ajoutées à agent_profile sont facultatives (valeurs par défaut).

-- 1. Statut et provenance de CHAQUE champ de la fiche : confirmé par le client, proposé par l'Agent, incomplet,
--    à vérifier, ou interdit/privé. Une ligne par champ et par entreprise (jamais partagée entre entreprises).
create table if not exists agent_config_field (
  organization_id text not null references organization(id) on delete cascade,
  field_key text not null,
  -- confirme | propose | incomplet | a_verifier | interdit
  status text not null default 'propose',
  -- conversation | formulaire | agent | import | revue
  source text not null default 'agent',
  confirmed_at timestamp,
  updated_by text references "user"(id) on delete set null,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  primary key (organization_id, field_key),
  constraint agent_config_field_key_chk check (char_length(field_key) <= 60),
  constraint agent_config_field_status_chk check (status in ('confirme', 'propose', 'incomplet', 'a_verifier', 'interdit')),
  constraint agent_config_field_source_chk check (source in ('conversation', 'formulaire', 'agent', 'import', 'revue'))
);

-- 2. Historique des changements : ancienne valeur, nouvelle valeur, date, auteur, et confirmation du client.
--    Écrit à chaque modification, qu'elle vienne du formulaire ou de la conversation.
create table if not exists agent_config_change (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  field_key text not null,
  old_value text not null default '',
  new_value text not null default '',
  -- conversation | formulaire | agent | import | revue
  source text not null,
  author_id text references "user"(id) on delete set null,
  -- Nom conservé même si le compte est supprimé (l'historique reste lisible).
  author_name text not null default '',
  -- true quand le client a explicitement donné ou confirmé la nouvelle valeur.
  confirmed boolean not null default false,
  created_at timestamp not null default now(),
  constraint agent_config_change_field_chk check (char_length(field_key) <= 60),
  constraint agent_config_change_source_chk check (source in ('conversation', 'formulaire', 'agent', 'import', 'revue'))
);
create index if not exists agent_config_change_org_idx on agent_config_change (organization_id, created_at desc);

-- 3. Conversation de configuration : le client peut reprendre l'entretien là où il s'est arrêté.
create table if not exists agent_config_message (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  -- user | assistant | system (system : ligne de contexte ajoutée par le logiciel, ex. « récapitulatif demandé »)
  role text not null,
  content text not null,
  -- Champs effectivement écrits par ce message : [{ "key": "hours", "status": "confirme" }]. Sert à afficher
  -- « j'ai rempli les horaires » sous la réponse et à ne rien réécrire deux fois.
  updates jsonb not null default '[]'::jsonb,
  created_at timestamp not null default now(),
  constraint agent_config_message_role_chk check (role in ('user', 'assistant', 'system')),
  constraint agent_config_message_content_chk check (char_length(content) <= 8000),
  constraint agent_config_message_updates_chk check (jsonb_typeof(updates) = 'array')
);
create index if not exists agent_config_message_org_idx on agent_config_message (organization_id, created_at);

-- 4. Vérification périodique (hebdomadaire par défaut) : PROPOSÉE, jamais imposée. Le client peut la reporter.
create table if not exists agent_config_review (
  organization_id text primary key references organization(id) on delete cascade,
  last_done_at timestamp,
  next_due_at timestamp not null default now(),
  -- Le client a reporté : aucune relance avant cette date.
  snoozed_until timestamp,
  done_count integer not null default 0,
  -- Ce que le client a répondu (questions/réponses de la dernière vérification), pour le suivi.
  last_answers jsonb not null default '{}'::jsonb,
  updated_at timestamp not null default now(),
  constraint agent_config_review_answers_chk check (jsonb_typeof(last_answers) = 'object')
);

-- 5. Scénarios de test avant activation, adaptés au secteur, corrigeables par le client.
create table if not exists agent_qa_scenario (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  -- Le type de situation : horaires | services | prix | devis | remise | client_mecontent | hors_sujet | inconnu | humain
  intent text not null,
  question text not null,
  -- Réponse attendue de l'Agent : proposée par le logiciel, puis corrigée/validée par le client.
  expected text not null default '',
  -- proposed (à relire) | approved (validée par le client) | rejected (écartée)
  status text not null default 'proposed',
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  constraint agent_qa_scenario_intent_chk check (intent in ('horaires', 'services', 'prix', 'devis', 'remise', 'client_mecontent', 'hors_sujet', 'inconnu', 'humain')),
  constraint agent_qa_scenario_status_chk check (status in ('proposed', 'approved', 'rejected')),
  constraint agent_qa_scenario_question_chk check (char_length(question) <= 500),
  constraint agent_qa_scenario_expected_chk check (char_length(expected) <= 2000)
);
create index if not exists agent_qa_scenario_org_idx on agent_qa_scenario (organization_id, intent);

-- 6. Cycle de vie de la configuration : brouillon → à vérifier → validé → actif → archivé.
--    Aucune activation automatique : il faut une validation explicite du client.
alter table agent_profile add column if not exists config_state text not null default 'brouillon';
alter table agent_profile add column if not exists config_state_changed_at timestamp;
-- Questions déjà posées / laissées de côté pendant l'entretien : { "asked": { "<clé>": "<date ISO>" }, "skipped": {...} }.
alter table agent_profile add column if not exists config_progress jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'agent_profile_config_state_chk') then
    alter table agent_profile
      add constraint agent_profile_config_state_chk check (config_state in ('brouillon', 'a_verifier', 'valide', 'actif', 'archive'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'agent_profile_config_progress_chk') then
    alter table agent_profile
      add constraint agent_profile_config_progress_chk check (jsonb_typeof(config_progress) = 'object');
  end if;
end
$$;
