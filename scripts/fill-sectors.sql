-- Migration one-shot : recopier customFields.secteur -> sector (natif) pour tous les contacts de l'espace ELsalah
UPDATE contact
SET sector = customFields->>'secteur',
    updated_at = now()
WHERE archived = false
  AND organization_id = (SELECT id FROM organization WHERE slug = 'elsalah' OR name ILIKE '%elsalah%' LIMIT 1)
  AND customFields ? 'secteur'
  AND (customFields->>'secteur') IS NOT NULL
  AND (customFields->>'secteur') <> '';
