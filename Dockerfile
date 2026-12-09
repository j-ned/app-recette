# syntax=docker/dockerfile:1

# --- Build : front Angular + bundle du serveur -------------------------------------------------
FROM node:25-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm build:server

# --- Exécution : Node seul, sans node_modules ni sources ---------------------------------------
FROM node:25-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=build /app/dist/app-recette/browser dist/app-recette/browser
COPY --from=build /app/dist/server dist/server
# Lu par `node dist/server/migrate.mjs`, au chemin relatif attendu.
COPY --from=build /app/server/db/migrations server/db/migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Migrations d'abord (toutes additives : l'ancienne version tolère le nouveau schéma), puis le
# serveur, qui remplace le shell pour recevoir SIGTERM.
CMD ["sh", "-c", "node dist/server/migrate.mjs && exec node dist/server/index.mjs"]
