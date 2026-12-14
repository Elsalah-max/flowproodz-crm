-- WhatsApp multi-clients via Kapso (coexiste avec la connexion Meta directe du propriétaire de la plateforme)
-- + Intégrations OAuth multi-clients via Composio (strictement limitées à la liste blanche de plateformes autorisées).
create table if not exists integration_kapso (
  organization_id text primary key references organization(id) on delete cascade,
  customer_id text not null,
  phone_number_id text unique,
  phone_number text,
  webhook_id text,
  webhook_secret_enc text,
  status text not null default 'pending',
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);

create table if not exists integration_composio (
  organization_id text not null references organization(id) on delete cascade,
  toolkit text not null,
  auth_config_id text not null,
  connected_account_id text not null,
  account_label text,
  status text not null default 'pending',
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  primary key (organization_id, toolkit)
);

alter table integration_kapso enable row level security;
alter table integration_composio enable row level security;
