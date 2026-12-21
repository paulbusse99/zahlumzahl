# Zahl um Zahl

Live-Quiz mit Spielbrett (Kategorien × 100–500 Punkte) für den Unterricht. Die Spielleitung steuert am Laptop/Beamer, die Schülerinnen und Schüler stimmen am Tablet ab. Die Fragen liegen als JSON-Datei vor und lassen sich schnell gegen ein anderes Thema tauschen.

> Stand: technisches Grundgerüst. Das Design ist bewusst schlicht und folgt später.

## Ansichten

| Adresse | Für wen | Zweck |
|---|---|---|
| `/` | alle | Startseite mit Links |
| `/host` | Spielleitung | Teams anlegen, Feld öffnen, Personen vorn wählen, auflösen, Punkte korrigieren (mit PIN) |
| `/board` | Beamer | Brett, Frage, Auflösung, Punktestand (ohne Bedienelemente) |
| `/play` | Tablets | Login mit Name + Team, abstimmen |
| `/offline` | Plan B | Läuft komplett im Browser, Punkte von Hand (ABCD-Karten), kein Tablet nötig |
| `/beamer` | Neues Beamer-Design (in Arbeit) | Zurzeit nur Demo-Ablauf ohne Spiellogik: Pfeiltasten ← →, R zeichnet neu wie nach einem Verbindungsabbruch, H blendet die Steuerleiste aus |
| `/tablet` | Neue Tablet-Ansicht (in Arbeit) | Zurzeit nur Demo-Ablauf ohne Spiellogik (Spielcode 4812): Weiter/Zurück unten oder ← →, H blendet die Steuerleiste aus. Hoch- und Querformat |

Spielleitung und Beamer können auch dasselbe Gerät sein: `/host` am Laptop, `/board` als zweites Fenster auf dem Beamer.

## Spielablauf und Wertung

1. Spielleitung legt Teams an (beliebig viele, ungleich groß). SuS loggen sich unter `/play` mit Name und Team ein.
2. Das Team am Zug wählt ein Feld. Die Spielleitung klickt es an und hakt die 1 oder 2 Personen an, die nach vorn gehen (Anzahl unter „Personen vorn“ umschaltbar).
3. Die Personen vorn schreiben ihre Lösung auf. Alle anderen SuS aller Teams stimmen gleichzeitig am Tablet ab.
4. Die Spielleitung klickt „Vorn richtig“ oder „Vorn falsch“:
   - Vorn richtig: Feldpunkte für das Team am Zug.
   - Abstimmung: Das Team mit dem höchsten Prozentsatz richtiger Stimmen bekommt die Feldpunkte zusätzlich. Bei Gleichstand bekommen alle Teams mit dem Höchstwert die Punkte. Bei 0 % bekommt niemand Punkte.
   - Prozentbasis: Teammitglieder außer den Personen vorn, einstellbar (siehe unten).
5. „Weiter“ gibt den Zug an das nächste Team.

### Einstellungen in der Spielleitung

| Einstellung | Standard | Wirkung |
|---|---|---|
| Getrennte Geräte ohne Stimme nicht mitzählen | an | Der Server prüft alle 15 s, ob jedes Tablet noch antwortet. Wer getrennt ist und keine Stimme abgegeben hat, fällt aus der Prozentbasis. Eine schon abgegebene Stimme zählt weiter. |
| Nicht abgestimmt zählt als falsch | an | Aus: Es zählen nur abgegebene Stimmen. |
| Timer fürs Abstimmen | 0 (aus) | Sekunden ab Öffnen der Frage. Danach nimmt die App keine Stimmen mehr an. „Abstimmung schließen“ und „Timer neu starten“ gehen auch von Hand. |

Antwortformate: Single Choice (A–D) und Schätzfragen (offen, richtig bei ±10 %, in der Fragendatei einstellbar).

## Fragen austauschen

Fragensätze liegen in `questions/*.json`. Neue Datei anlegen, prüfen und in der Spielleitung unter „Fragensatz“ laden:

```bash
npm run check   # prüft alle Fragensätze auf Fehler
```

Aufbau:

```json
{
  "title": "Name des Quiz",
  "tolerance": 0.1,
  "categories": [
    {
      "name": "Kategorie",
      "questions": [
        { "points": 100, "type": "choice", "question": "3 + 4 · 5 = ?", "options": ["35", "23", "27", "60"], "answer": 1 },
        { "points": 200, "type": "estimate", "question": "Wie viele …?", "answer": 624, "unit": "Stück" }
      ]
    }
  ]
}
```

`answer` ist bei Single Choice die Nummer der richtigen Option, beginnend bei 0 (0 = A, 1 = B, …).

## Lokal starten

```bash
npm install
HOST_PIN=1234 npm start      # http://localhost:3000
npm test                     # Tests der Spiellogik
```

Umgebungsvariablen: `PORT` (3000), `HEARTBEAT_MS` (15000, Abstand der Verbindungsprüfung), `HOST_PIN` (PIN für Spielleitung und Fragendateien; leer = ungeschützt), `QUESTIONS` (Fragensatz beim ersten Start), `QUESTIONS_DIR`, `DATA_DIR` (Spielstand, wird nach jeder Änderung in `data/state.json` gespeichert und nach einem Neustart geladen).

Neues Spiel von vorn: in der Spielleitung den Fragensatz neu laden (Teams bleiben) oder den Server stoppen und `data/state.json` löschen.

## Deploy auf dem netcup-VPS (Docker + Caddy)

Adresse: **https://quiz.lehr-planer.de** (Tablets: `/play`, Spielleitung: `/host`).

Gleiches Muster wie beim Lehrplaner (siehe dort `docs/deployment.md`): Die App läuft als Container im Docker-Netz `web`, veröffentlicht keinen Port, und Caddy unter `/srv/caddy` übernimmt TLS.

```text
/srv/zahlumzahl/app            Git-Klon dieses Repos
/srv/zahlumzahl/compose.yaml   Kopie von deploy/compose.yaml
/srv/zahlumzahl/.env           HOST_PIN=..., chmod 600, nicht im Repo
/srv/zahlumzahl/deploy.sh      Kopie von deploy/deploy.sh (nur für automatisches Deployment)
```

### Einmalig einrichten

1. DNS: A-Eintrag (und AAAA) für `quiz.lehr-planer.de` auf `152.53.248.192`. Mit `dig +short quiz.lehr-planer.de` prüfen, bevor Caddy neu lädt (Let's-Encrypt-Sperre bei Fehlversuchen).
2. Deploy-Key wie beim Lehrplaner (Lesezugriff genügt):
   ```bash
   ssh-keygen -t ed25519 -C "deploy-zahlumzahl" -f ~/.ssh/deploy_zahlumzahl -N ""
   # .pub bei GitHub → zahlumzahl → Settings → Deploy keys eintragen
   # ~/.ssh/config:  Host github-zahlumzahl / HostName github.com / User git / IdentityFile ~/.ssh/deploy_zahlumzahl
   git clone git@github-zahlumzahl:paulbusse99/zahlumzahl.git /srv/zahlumzahl/app
   ```
3. Compose und PIN:
   ```bash
   cd /srv/zahlumzahl
   cp app/deploy/compose.yaml compose.yaml
   echo "HOST_PIN=bitte-aendern" > .env && chmod 600 .env
   docker compose up -d --build
   ```
4. Den Block aus `deploy/Caddyfile` in `/srv/caddy/Caddyfile` einfügen, dann:
   ```bash
   cd /srv/caddy && docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
   ```

### Aktualisieren

Von Hand: `cd /srv/zahlumzahl/app && git pull && cd .. && docker compose up -d --build`.
Neue Fragensätze kommen per `git pull` und brauchen nur `docker compose restart`.

Automatisch (optional, wie beim Lehrplaner): `.github/workflows/deploy.yml` testet jeden Push und löst danach per SSH `/srv/zahlumzahl/deploy.sh` aus. Einrichtung analog zu `docs/deployment.md` im Lehrplaner (eigener, auf das Skript beschränkter Schlüssel in `authorized_keys`, Secrets `DEPLOY_SSH_KEY`, `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_KNOWN_HOSTS`). Der Deploy-Schritt läuft erst, wenn unter Settings → Variables `DEPLOY_ENABLED=true` gesetzt ist.

Alternativen ohne Docker bzw. mit nginx: `deploy/zahlumzahl.service` und `deploy/nginx.conf`.

## Plan B ohne Tablets

`/offline` braucht keinen WebSocket. Fragensatz vom Server laden (PIN) oder eine JSON-Datei auswählen. Ohne Netz: den Ordner `public/` auf den Laptop kopieren, `offline.html` öffnen und die JSON-Datei per Dateiauswahl laden. Der Spielstand liegt im Browser (localStorage).
