create table if not exists agent_owner_question (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  conversation_id text not null references conversation(id) on delete cascade,
  question text not null,
  status text not null default 'pending',
  answered_at timestamp,
  created_at timestamp not null default now()
);

create index if not exists agent_owner_question_org_status_idx on agent_owner_question (organization_id, status);
create index if not exists agent_owner_question_conv_status_idx on agent_owner_question (conversation_id, status);
