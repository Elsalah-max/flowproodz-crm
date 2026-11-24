-- Dossier commercial vivant d'un contact : ce qu'il cherche, ce qu'il a déjà dit, ce que l'équipe ou l'Agent lui a promis,
-- ce qui attend une validation et la prochaine action utile. Mis à jour par l'Agent à chaque échange (bornes et validation côté serveur),
-- lisible et modifiable par le propriétaire. Un seul dossier par contact, propre à l'espace de l'entreprise.

create table if not exists contact_brief (
  organization_id text not null references organization(id) on delete cascade,
  contact_id text not null references contact(id) on delete cascade,
  -- Ce que la personne cherche (une phrase).
  wants text not null default '',
  -- Ce qu'elle a déjà dit (faits courts : « Turquie en juillet », « 4 personnes »).
  known jsonb not null default '[]'::jsonb,
  -- Promesses faites : [{ "text": "...", "since": "2026-11-24T10:00:00.000Z", "done": false }]. La date est posée par le serveur.
  promises jsonb not null default '[]'::jsonb,
  -- Ce qui attend une validation (accord du responsable, réponse du client…).
  pending jsonb not null default '[]'::jsonb,
  -- La prochaine action utile (une phrase).
  next_action text not null default '',
  -- true quand le propriétaire a corrigé le dossier à la main (l'Agent en tient compte et ne l'écrase pas à l'aveugle).
  edited_by_owner boolean not null default false,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  primary key (organization_id, contact_id),
  constraint contact_brief_wants_chk check (char_length(wants) <= 400),
  constraint contact_brief_next_chk check (char_length(next_action) <= 300),
  constraint contact_brief_known_chk check (jsonb_typeof(known) = 'array'),
  constraint contact_brief_promises_chk check (jsonb_typeof(promises) = 'array'),
  constraint contact_brief_pending_chk check (jsonb_typeof(pending) = 'array')
);
