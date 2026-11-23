-- Association durable d'un expéditeur à une fiche, enregistrée SEULEMENT après un rattachement manuel avec la case cochée.
-- Clé exacte et structurée, propre à l'espace et au canal : numéro complet (E.164), e-mail complet en minuscules,
-- ou identifiant Messenger / Instagram. Jamais les 8 derniers chiffres, jamais le titre de la conversation.

-- Expéditeur structuré d'une conversation « À rapprocher » (copié des données du message reçu, jamais déduit de son titre).
alter table conversation add column if not exists sender_key_type text;
alter table conversation add column if not exists sender_key_value text;

create table if not exists contact_alias (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  contact_id text not null references contact(id) on delete cascade,
  channel text not null,
  key_type text not null,
  key_value text not null,
  created_by text references "user"(id) on delete set null,
  created_at timestamp not null default now(),
  revoked_at timestamp,
  revoked_by text references "user"(id) on delete set null,
  constraint contact_alias_channel_key_chk check (
    (channel = 'WhatsApp' and key_type = 'phone_e164')
    or (channel = 'E-mail' and key_type = 'email')
    or (channel = 'Messenger' and key_type = 'messenger_id')
    or (channel = 'Instagram' and key_type = 'instagram_id')
  ),
  constraint contact_alias_phone_chk check (key_type <> 'phone_e164' or key_value ~ '^\+[1-9][0-9]{7,14}$'),
  constraint contact_alias_email_chk check (key_type <> 'email' or (key_value = lower(key_value) and key_value ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  constraint contact_alias_revoked_chk check ((revoked_at is null) = (revoked_by is null) or revoked_at is not null)
);

-- Une seule association ACTIVE par expéditeur (espace + canal + type de clé + valeur) ; les révoquées restent pour l'historique.
create unique index if not exists contact_alias_active_uniq
  on contact_alias (organization_id, channel, key_type, key_value)
  where revoked_at is null;
create index if not exists contact_alias_contact_idx on contact_alias (contact_id) where revoked_at is null;
