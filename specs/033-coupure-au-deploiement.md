# 033 — Coupure plus courte au déploiement

## Description

### Contexte

Constat fait sur srv-home le 2026-12-12, au déploiement de 12 h 33 UTC (PR #111), en lecture
seule :

- Dokploy déploie par `docker compose … up -d`. Compose supprime l'ancien conteneur `app`
  (12:33:06), lance `migrate` (12:33:18 → 12:33:19), puis démarre le nouveau `app` (12:33:19).
- Traefik ne route pas vers un conteneur dont la santé est encore `starting`.
- Le contrôle de santé de l'image (`Dockerfile`) passe toutes les 30 s. Docker garde cet intervalle
  pendant la période de démarrage quand `start_interval` n'est pas fixé : le premier contrôle,
  donc le premier trafic, arrive 30 s après le démarrage.
- Résultat : environ 45 s de 404 Traefik à chaque déploiement (13 s sans conteneur, puis 30 s
  d'attente du contrôle).

### Décisions (2026-12-12)

- Le service `app` de `deploy/compose.yaml` contrôle sa santé toutes les **2 s pendant sa période
  de démarrage** (`start_interval: 2s`, `start_period: 20s`). Après, l'intervalle de 30 s de
  l'image reprend.
- La commande du contrôle reste celle de l'image (`Dockerfile`) : le compose ne fixe que la
  cadence de démarrage, Docker hérite du reste.
- Coupure attendue : environ 15 s au lieu de 45 s.
- **Hors périmètre** : zéro coupure. Il faudrait passer Dokploy en mode « stack » (Swarm,
  `update_config.order: start-first`), repenser le service `migrate` et garder chaque migration
  compatible avec la version encore en ligne.

### Critères d'acceptation

1. `.github/scripts/compose.check.sh` échoue si le service `app` n'a pas de `start_interval` de
   5 s au plus.
2. Le contrôle reste celui de l'image : le compose ne déclare pas de `test` pour `app`.
3. Après le déploiement, `docker inspect` du conteneur `app` montre `StartInterval` = 2 s et le
   test hérité de l'image ; le conteneur passe `healthy`.

### Retour arrière

Retirer le bloc `healthcheck` du service `app` : l'image reprend sa cadence de 30 s.
