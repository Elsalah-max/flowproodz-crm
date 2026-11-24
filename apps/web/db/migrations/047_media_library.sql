-- Bibliothèque de l'Agent : photos et documents d'une entreprise (biens, produits, brochures…), que l'Agent peut envoyer à un client
-- qui les demande. Une « fiche » (media_item) regroupe plusieurs fichiers (media_file). Propre à l'espace de l'entreprise.

create table if not exists media_item (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  -- Identifiant court et lisible que l'Agent utilise pour choisir la fiche (B1, B2…) ; unique dans l'espace.
  code text not null,
  title text not null,
  -- Ce que l'Agent est en droit de dire de cette fiche (surface, chambres, prix…) : il ne décrit jamais rien d'autre.
  description text not null default '',
  archived boolean not null default false,
  created_by text references "user"(id) on delete set null,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  constraint media_item_code_chk check (code ~ '^[A-Za-z0-9-]{1,12}$'),
  constraint media_item_title_chk check (char_length(title) between 1 and 120),
  constraint media_item_description_chk check (char_length(description) <= 1500)
);
create unique index if not exists media_item_code_uniq on media_item (organization_id, code);
create index if not exists media_item_org_idx on media_item (organization_id) where archived = false;

create table if not exists media_file (
  id text primary key,
  organization_id text not null references organization(id) on delete cascade,
  item_id text not null references media_item(id) on delete cascade,
  name text not null,
  mime text not null,
  size integer not null,
  data bytea not null,
  caption text not null default '',
  position integer not null default 0,
  created_at timestamp not null default now(),
  -- Types acceptés : images et PDF seulement (jamais un fichier exécutable ou une page web).
  constraint media_file_mime_chk check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  constraint media_file_size_chk check (size > 0 and size <= 5242880),
  constraint media_file_caption_chk check (char_length(caption) <= 300)
);
create index if not exists media_file_item_idx on media_file (item_id, position);
create index if not exists media_file_org_idx on media_file (organization_id);

-- Ce qui a été envoyé dans un message (fiche, fichiers) : l'Inbox l'affiche et l'Agent sait ce qu'il a déjà envoyé à ce contact.
alter table message add column if not exists media jsonb;
