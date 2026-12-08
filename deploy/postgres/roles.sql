-- Séparation des rôles Postgres de RecetteFlix. À jouer avec le rôle actuel de DATABASE_URL, qui
-- possède les tables et reste le seul à migrer le schéma ; il faut qu'il puisse créer des rôles
-- (c'est le cas de l'utilisateur d'un service Database de Dokploy).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -v app_password="$(openssl rand -hex 32)" \
--     -v cron_password="$(openssl rand -hex 32)" \
--     -v backup_password="$(openssl rand -hex 32)" \
--     -f deploy/postgres/roles.sql
--
-- Rejouable : relancer le script change les mots de passe et réapplique les droits, sans rien
-- casser. Procédure de bascule et de retour arrière : docs/deploiement.md.
--
--   recetteflix_app     lit et écrit les données ; ne crée, ne modifie, ne supprime aucune table
--   recetteflix_cron    lit et efface dans les seules tables que purgent les tâches planifiées
--   recetteflix_backup  lit tout, n'écrit rien

-- Un droit déjà accordé n'est pas une alerte : le script est fait pour être rejoué.
SET client_min_messages = warning;

SELECT format('CREATE ROLE %I LOGIN', role)
FROM unnest(ARRAY['recetteflix_app', 'recetteflix_cron', 'recetteflix_backup']) AS role
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role)
\gexec

ALTER ROLE recetteflix_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_password';
ALTER ROLE recetteflix_cron LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'cron_password';
ALTER ROLE recetteflix_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'backup_password';

-- Postgres 15+ ne laisse déjà plus PUBLIC créer dans `public` ; redit ici pour une base héritée
-- d'une version antérieure.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Application : données seulement. Ni TRUNCATE, ni REFERENCES, ni TRIGGER.
GRANT USAGE ON SCHEMA public TO recetteflix_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO recetteflix_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO recetteflix_app;
-- Les tables qu'une migration créera plus tard s'ouvrent d'elles-mêmes à l'application.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO recetteflix_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO recetteflix_app;

-- Cron : les seules tables des purges (messages et conversations expirés, compteurs de débit,
-- sessions, liens à usage unique et invitations périmés). Une nouvelle purge demande une ligne ici.
GRANT USAGE ON SCHEMA public TO recetteflix_cron;
GRANT SELECT, DELETE ON messages, conversations, rate_limits, sessions, verifications, group_invitations
  TO recetteflix_cron;

-- Sauvegarde : lecture de toute la base, schéma `drizzle` des migrations compris, présent et futur.
GRANT pg_read_all_data TO recetteflix_backup;
