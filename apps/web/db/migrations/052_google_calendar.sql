-- Google Agenda : les rendez-vous pris par l'Agent (et validés par le propriétaire) sont créés dans l'agenda Google de l'espace,
-- avec un vrai lien Google Meet en visio ; les créneaux où le propriétaire est occupé dans Google Agenda ne sont jamais proposés.
create table if not exists integration_google_calendar (
  organization_id text primary key references organization(id) on delete cascade,
  -- Compte Google connecté (affiché à l'écran).
  email text not null,
  -- Jeton de rafraîchissement Google, chiffré (AES-GCM).
  refresh_enc text not null,
  -- Agenda utilisé : « primary » = l'agenda principal du compte.
  calendar_id text not null default 'primary',
  created_at timestamp not null default now()
);

-- Événement Google créé pour un rendez-vous de l'agenda du CRM (pour l'afficher et éviter un doublon).
alter table activity add column if not exists google_event_id text;
