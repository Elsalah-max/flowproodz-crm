-- Paiement en ligne des factures : en plus de Konnect, Flouci (wallet et carte) et ClicToPay (cartes bancaires via la SMT,
-- utilisé aussi par Banque Zitouna « Zitoun@Pay » et les autres banques tunisiennes).

-- Identifiants de chaque moyen de paiement d'un espace. Le secret est chiffré (AES-GCM, même clé que les autres intégrations).
create table if not exists integration_payment (
  organization_id text not null references organization(id) on delete cascade,
  -- flouci | clictopay
  provider text not null,
  -- Flouci : jeton public de l'application ; ClicToPay : identifiant marchand (userName). Jamais secret.
  public_key text not null,
  -- Flouci : jeton privé ; ClicToPay : mot de passe marchand. Chiffré.
  secret_enc text not null,
  -- Mode test (ClicToPay : test.clictopay.com ; Flouci : clés de l'application de test).
  sandbox boolean not null default false,
  created_at timestamp not null default now(),
  primary key (organization_id, provider)
);

-- Fournisseur de chaque paiement en ligne (les paiements existants sont des paiements Konnect).
alter table online_payment add column if not exists provider text not null default 'konnect';
