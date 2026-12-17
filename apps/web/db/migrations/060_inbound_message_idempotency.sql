-- Un identifiant externe est fourni par Meta, Kapso, Messenger, Instagram ou Gmail.
-- Il ne doit jamais déclencher deux fois le traitement d'un message client.
-- L'index est partiel pour laisser les messages internes/sortants sans external_id
-- ou avec un identifiant technique réutilisable.
create unique index if not exists message_inbound_external_id_uniq
  on message (external_id)
  where external_id is not null and from_customer = true;
