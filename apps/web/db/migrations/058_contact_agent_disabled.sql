-- Interrupteur individuel par fiche contact : permet de désactiver les réponses automatiques de l'Agent
-- pour un client précis (VIP, client actif géré à la main, partenaire…) tout en conservant le résumé automatique dans le CRM.
alter table contact add column if not exists agent_disabled boolean not null default false;
