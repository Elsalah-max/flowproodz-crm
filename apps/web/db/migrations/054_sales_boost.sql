-- Qualification BANT (dossier commercial) : signaux structurés en plus de « known » (texte libre), pour calculer
-- une température de prospect (chaud / tiède / froid) côté logiciel, jamais décidée par le seul modèle.
alter table contact_brief add column if not exists budget text not null default '';
alter table contact_brief add column if not exists timeline text not null default '';
alter table contact_brief add column if not exists decision_maker text not null default '';

-- Questions posées au propriétaire (ask_owner) : la réponse donnée est gardée pour pouvoir l'ajouter en un clic
-- à la FAQ de l'entreprise (la base de connaissances grandit toute seule). faq_status : none, added, dismissed.
alter table agent_owner_question add column if not exists answer text;
alter table agent_owner_question add column if not exists faq_status text not null default 'none';
