# Flowproodz CRM

CRM multi-utilisateurs : contacts, entreprises, opportunités (pipeline), activités, inbox interne, équipe.
Pile : TanStack Start (React 19) · PostgreSQL · Drizzle ORM · Better Auth · Tailwind + shadcn/ui.

Toutes les données sont stockées dans PostgreSQL et cloisonnées par organisation. Aucune donnée de démonstration.

## Fonctionnalités

| Module | Ce qui fonctionne |
|---|---|
| Authentification | Création du compte propriétaire au premier lancement, connexion/déconnexion, sessions 14 jours, limitation des tentatives |
| Contacts | Création, modification, archivage, recherche (nom, e-mail, téléphone, entreprise), filtre par statut, fiche liée |
| Entreprises | CRUD, recherche, fiche avec contacts/opportunités/activités, associer / détacher un contact |
| Opportunités | Pipeline (glisser-déposer + menu « Déplacer vers »), vue liste, gagnée/perdue, totaux par étape |
| Activités | Tâche / appel / rendez-vous / note, onglets À faire, Aujourd'hui, À venir, En retard, Terminées, rouvrir |
| Inbox | Journal des échanges et notes d'équipe (conversations, messages, priorité, assignation, résolution) |
| Équipe | Le propriétaire ajoute des membres, réinitialise leur mot de passe, les retire |
| Tableau de bord | Chiffres calculés en base : contacts, pipeline, pondéré, CA gagné, taux de réussite, activités |
| Paramètres | Profil, nom de l'entreprise, changement de mot de passe |

**Limites assumées :** l'Inbox n'est pas connectée à de vrais canaux (e-mail, WhatsApp) : on y consigne les échanges.
Pas de facturation, d'API publique, d'intégrations ni d'IA.

## Développement local

```bash
# 1. Base PostgreSQL (port 5434)
docker compose -f docker-compose.dev.yml up -d

# 2. Dépendances et configuration
npm install
cp apps/web/.env.example apps/web/.env      # puis définir BETTER_AUTH_SECRET (32+ caractères)

# 3. Migrations puis serveur de dev
cd apps/web
npm run db:migrate
npm run dev                                  # http://localhost:4002
```

Au premier lancement, la page de connexion propose de créer le compte propriétaire.

Vérifications : `npm run typecheck -w web` · `npm run lint -w web` · `npm run build -w web`.

## Déploiement (Docker)

Prérequis : un serveur avec Docker, un nom de domaine, un reverse proxy HTTPS (Caddy, Nginx, Traefik…) vers le port de l'application.

```bash
cp .env.production.example .env.production   # renseigner les 3 valeurs obligatoires
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

- `BETTER_AUTH_URL` : URL publique **en https** (sécurise les cookies et valide l'origine des requêtes).
- `BETTER_AUTH_SECRET` : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- `POSTGRES_PASSWORD` : mot de passe long et unique.
- Les migrations s'appliquent automatiquement à chaque démarrage (idempotentes).
- Santé : `GET /healthz` (200 si la base répond).
- `ALLOW_PUBLIC_SIGNUP=true` autorise n'importe qui à créer son propre espace. Laissez `false` pour un CRM privé : les collaborateurs sont ajoutés par le propriétaire depuis **Équipe**.

### Sauvegarde et restauration

```bash
docker compose -f docker-compose.prod.yml exec db pg_dump -U flowproodz flowproodz > sauvegarde.sql
docker compose -f docker-compose.prod.yml exec -T db psql -U flowproodz flowproodz < sauvegarde.sql
```

Planifiez la sauvegarde (cron) et conservez-la hors du serveur.

### Avec Supabase (base PostgreSQL hébergée)

Supabase remplace uniquement la base de données : l'application a toujours besoin d'un hébergeur Node (VPS, Render, Railway, Fly…).

1. Créez un projet Supabase, puis **Connect → Session pooler** et copiez l'URI (remplacez `[YOUR-PASSWORD]`).
2. Dans l'environnement de l'application : `DATABASE_URL=<cette URI>` et `DATABASE_SSL=true`.
3. Au démarrage, les migrations créent les tables dans la base Supabase et **les verrouillent** (RLS activé, accès `anon`/`authenticated` retirés) : l'API publique de Supabase ne peut ni lire ni écrire ces données. L'application s'y connecte directement et gère elle-même le cloisonnement par client. Ne créez pas de politique RLS permissive sur ces tables.
4. Ne partagez jamais ce mot de passe ni le fichier `.env.production`.

### Hébergeur sans Docker

Toute plateforme Node 20+ avec PostgreSQL convient : `npm ci && npm run build -w web`, puis, dans `apps/web`,
`npm run db:migrate && npm start` avec les variables `DATABASE_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `PORT`.

## Structure

```
apps/web/db/migrations   Schéma SQL (idempotent, appliqué par scripts/migrate.mjs)
apps/web/src/server      Fonctions serveur (auth + un fichier par domaine), toutes filtrées par organisation
apps/web/src/routes      Pages (routes protégées sous _app.*)
apps/web/src/components  Composants CRM (components/crm) et coquille applicative
packages/ui              Composants UI partagés (shadcn/ui)
```

Ajouter une migration : créer `apps/web/db/migrations/00N_description.sql` (SQL idempotent), elle sera appliquée au prochain démarrage.
