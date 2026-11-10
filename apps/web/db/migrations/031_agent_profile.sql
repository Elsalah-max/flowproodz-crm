-- Agent : fiche entreprise (secteur, réponses, offres, questions fréquentes, résumé validé) et documents fournis.
CREATE TABLE IF NOT EXISTS agent_profile (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  sector text,
  answers jsonb NOT NULL DEFAULT '{}',
  tone text NOT NULL DEFAULT 'vous_chaleureux',
  languages jsonb NOT NULL DEFAULT '["fr"]',
  offers jsonb NOT NULL DEFAULT '[]',
  faq jsonb NOT NULL DEFAULT '[]',
  summary text,
  summary_validated_at timestamp,
  updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agent_document (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  data bytea NOT NULL,
  -- Texte lisible tout de suite (TXT, CSV) ; les PDF et images sont lus directement par l'Agent.
  text_content text,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_document_org_idx ON agent_document (organization_id);
