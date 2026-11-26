-- Conversions publicitaires : le CRM renvoie à Meta et à Google les prospects devenus QUALIFIÉS et les ventes GAGNÉES,
-- pour que les publicités apprennent à trouver des clients qui achètent (pas seulement des gens qui remplissent un formulaire).

-- Identifiants de clic publicitaire du contact, gardés à son arrivée : { "gclid": "…", "fbclid": "…", "ttclid": "…", "at": "ISO" }.
alter table contact add column if not exists ad_click jsonb;

-- Réglages de l'espace. Meta : identifiant du jeu de données (pixel) et jeton d'accès de l'API Conversions (chiffré).
-- Google : jeton secret de l'adresse du fichier relu chaque jour par Google Ads (importation planifiée) et noms des conversions.
create table if not exists integration_conversions (
  organization_id text primary key references organization(id) on delete cascade,
  meta_dataset_id text,
  meta_token_enc text,
  -- Code de test du gestionnaire d'événements Meta (facultatif) : les événements apparaissent dans « Tester les événements ».
  meta_test_code text,
  google_feed_token text unique,
  google_won_name text not null default 'Vente CRM',
  google_qualified_name text not null default 'Prospect qualifié CRM',
  created_at timestamp not null default now()
);

-- Chaque conversion est FIGÉE une seule fois (date, montant) : Google et Meta la reçoivent toujours identique, jamais en double.
create table if not exists ad_conversion (
  organization_id text not null references organization(id) on delete cascade,
  deal_id text not null,
  -- qualified : l'opportunité a dépassé l'étape « Prospect » ; won : l'opportunité est « Gagnée ».
  kind text not null,
  contact_id text,
  occurred_at timestamp not null,
  value numeric(14, 3) not null default 0,
  currency text not null default 'TND',
  meta_sent_at timestamp,
  meta_error text,
  created_at timestamp not null default now(),
  primary key (organization_id, deal_id, kind)
);
create index if not exists ad_conversion_pending_meta on ad_conversion (organization_id) where meta_sent_at is null;
