#!/bin/sh
# Wird von GitHub Actions per SSH ausgelöst (.github/workflows/deploy.yml).
# Liegt auf dem Server unter /srv/zahlumzahl/deploy.sh, AUSSERHALB des Git-Klons,
# damit ein Push den fest eingetragenen SSH-Befehl nicht ändern kann.
set -eu

APP_DIR=/srv/zahlumzahl/app
COMPOSE_DIR=/srv/zahlumzahl

exec 9>/tmp/deploy-zahlumzahl.lock
flock 9

echo "[$(date '+%F %T')] Deployment startet"
cd "$APP_DIR" && git pull --ff-only
cd "$COMPOSE_DIR" && docker compose up -d --build
docker image prune -f

for i in $(seq 1 15); do
  if docker compose exec -T zahlumzahl wget -q -O /dev/null http://127.0.0.1:3000/healthz; then
    echo "[$(date '+%F %T')] Deployment fertig, App antwortet"
    exit 0
  fi
  sleep 2
done
echo "[$(date '+%F %T')] FEHLER: App antwortet nicht" >&2
docker compose logs --tail 30 zahlumzahl >&2
exit 1
