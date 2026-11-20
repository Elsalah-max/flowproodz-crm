create table if not exists integration_kapso (
  organization_id text primary key references organization(id) on delete cascade,
  customer_id text not null,
  phone_number_id text unique,
  phone_number text,
  status text not null default 'pending',
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);
