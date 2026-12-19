-- Garde de schéma non destructive pour les déploiements où 057 a été marqué
-- appliqué alors que la table n'a pas été créée (ou a été créée partiellement).
-- Aucune ligne n'est supprimée et toutes les opérations sont idempotentes.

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

alter table integration_composio add column if not exists organization_id text;
alter table integration_composio add column if not exists toolkit text;
alter table integration_composio add column if not exists auth_config_id text;
alter table integration_composio add column if not exists connected_account_id text;
alter table integration_composio add column if not exists account_label text;
alter table integration_composio add column if not exists status text default 'pending';
alter table integration_composio add column if not exists created_at timestamp default now();
alter table integration_composio add column if not exists updated_at timestamp default now();
create index if not exists integration_composio_org_idx on integration_composio (organization_id);
alter table integration_composio enable row level security;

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
alter table integration_kapso enable row level security;
