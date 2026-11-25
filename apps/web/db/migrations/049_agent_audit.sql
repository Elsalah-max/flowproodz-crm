-- Audit de fiabilité de l'Agent : on rejoue des situations types de SON métier sur SA fiche (offres, règles, charte) avec le vrai modèle,
-- sans toucher aux conversations ni aux contacts réels, et on garde le score. Le mode automatique ne s'ouvre que si l'audit est bon et récent.

create table if not exists agent_audit (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  -- running : en cours ; done : terminé ; failed : échec technique (clé, réseau, quota…)
  status text not null default 'running',
  -- Score de qualité en % (0 à 100) ; null tant que l'audit n'est pas terminé.
  score integer,
  -- Nombre de fautes graves (prix inventé, remise hors plafond, mot interdit, disponibilité inventée, silence…). Doit être 0.
  critical integer,
  -- ready : prêt ; almost : presque prêt ; fix : à corriger.
  verdict text,
  -- Détail par situation : [{ id, title, client, reply, checks: [{ key, label, critical, ok, advice }] }]
  details jsonb not null default '[]'::jsonb,
  -- Date de dernière modification de la fiche au moment de l'audit : si la fiche change ensuite, l'audit n'est plus valable.
  profile_updated_at timestamp,
  error text,
  started_by text references "user"(id) on delete set null,
  created_at timestamp not null default now(),
  finished_at timestamp,
  constraint agent_audit_status_chk check (status in ('running', 'done', 'failed')),
  constraint agent_audit_verdict_chk check (verdict is null or verdict in ('ready', 'almost', 'fix')),
  constraint agent_audit_score_chk check (score is null or (score between 0 and 100)),
  constraint agent_audit_details_chk check (jsonb_typeof(details) = 'array')
);
create index if not exists agent_audit_org_idx on agent_audit (organization_id, created_at desc);
