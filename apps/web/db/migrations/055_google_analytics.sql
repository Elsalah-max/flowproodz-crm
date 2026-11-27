-- Google Analytics (GA4) PAR CLIENT : chaque entreprise connecte son propre compte Google et voit les statistiques
-- de SON site (visiteurs, pages vues, pages les plus vues), dans le CRM. Distinct de GA_MEASUREMENT_ID (mesure du
-- site public Flowproodz lui-même, réglée une fois par la plateforme) : ici, un vrai jeton par espace.
create table if not exists integration_google_analytics (
  organization_id text primary key references organization(id) on delete cascade,
  email text not null,
  refresh_enc text not null,
  property_id text not null,
  property_name text not null,
  created_at timestamp not null default now()
);
