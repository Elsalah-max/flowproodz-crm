-- AUDIT : score de QUALITÉ COMMERCIALE, distinct du score de fiabilité existant. La fiabilité dit si l'Agent est prudent
-- (aucun prix inventé, aucune remise hors plafond...) ; ce nouveau score dit s'il VEND bien (découverte, ton, objections,
-- toujours une suite). Un seul jugement par audit, jamais bloquant : si le jugement échoue, commercial reste NULL.
alter table agent_audit add column if not exists commercial jsonb;
