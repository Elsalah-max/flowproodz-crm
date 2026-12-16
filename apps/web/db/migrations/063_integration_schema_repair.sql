-- Réparation idempotente pour les déploiements où la migration 057 a été
-- marquée comme appliquée alors que les tables ou certaines colonnes manquent.
-- Aucune donnée n'est supprimée.
create table if not exists integration_kapso (
  organization_id text primary key references organization(id) on delete cascade,
  customer_id text,
  phone_number_id text,
  phone_number text,
  webhook_id text,
  webhook_secret_enc text,
  status text default 'pending',
  created_at timestamp default now(),
  updated_at timestamp default now()
);

alter table integration_kapso add column if not exists organization_id text;
alter table integration_kapso add column if not exists customer_id text;
alter table integration_kapso add column if not exists phone_number_id text;
alter table integration_kapso add column if not exists phone_number text;
alter table integration_kapso add column if not exists webhook_id text;
alter table integration_kapso add column if not exists webhook_secret_enc text;
alter table integration_kapso add column if not exists status text default 'pending';
alter table integration_kapso add column if not exists created_at timestamp default now();
alter table integration_kapso add column if not exists updated_at timestamp default now();
create index if not exists integration_kapso_org_idx on integration_kapso (organization_id);

create table if not exists integration_composio (
  organization_id text not null references organization(id) on delete cascade,
  toolkit text not null,
  auth_config_id text,
  connected_account_id text,
  account_label text,
  status text default 'pending',
  created_at timestamp default now(),
  updated_at timestamp default now(),
  primary key (organization_id, toolkit)
);

alter table integration_composio add column if not exists organization_id text;
alter table integration_composio add column if not exists toolkit text;
alter table integration_composio add column if not exists auth_config_id text;
alter table integration_composio add column if not exists connected_account_id text;
alter table integration_composio add column if not exists account_label text;
alter table integration_composio add column if not exists status text default 'pending';
alter table integration_composio add column if not exists created_at timestamp default now();
alter table integration_composio add column if not exists updated_at timestamp default now();
create index if not exists integration_composio_org_idx on integration_composio (organization_id);
alter table integration_kapso enable row level security;
alter table integration_composio enable row level security;
