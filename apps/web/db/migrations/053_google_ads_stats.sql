-- Statistiques Google Ads dans le CRM, SANS jeton développeur Google : un script collé une fois dans Google Ads
-- (Outils > Actions groupées > Scripts) envoie chaque jour les chiffres des campagnes à l'adresse secrète de l'espace.

-- Réglages de l'espace : jeton secret de l'adresse, compte vu au dernier envoi.
create table if not exists integration_google_ads_stats (
  organization_id text primary key references organization(id) on delete cascade,
  token text not null unique,
  customer_id text,
  account_name text,
  currency text,
  last_push_at timestamp,
  created_at timestamp not null default now()
);

-- Une ligne par campagne et par jour. Chaque envoi REMPLACE les jours qu'il couvre (jamais de double comptage).
create table if not exists google_ads_daily (
  organization_id text not null references organization(id) on delete cascade,
  campaign_id text not null,
  day date not null,
  campaign_name text not null,
  cost numeric(14, 3) not null default 0,
  impressions integer not null default 0,
  clicks integer not null default 0,
  conversions numeric(12, 2) not null default 0,
  primary key (organization_id, campaign_id, day)
);
create index if not exists google_ads_daily_org_day on google_ads_daily (organization_id, day);
