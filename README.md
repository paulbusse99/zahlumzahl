# Zahl um Zahl

Live-Quiz mit Spielbrett (Kategorien × 100–500 Punkte) für den Unterricht. Die Spielleitung steuert am Laptop/Beamer, die Schülerinnen und Schüler stimmen am Tablet ab. Die Fragen liegen als JSON-Datei vor und lassen sich schnell gegen ein anderes Thema tauschen.

## Ansichten

| Adresse | Für wen | Zweck |
|---|---|---|
| `/` | Tablets | Spielcode eingeben, Name + Team wählen, abstimmen |
| `/host` | Spielleitung (Laptop) | Spielcode, Fragenset, Modus, Lobby, Leute vorn, Weiter-Schritte, Timer, Rückgängig, Bearbeiten, Endstand (mit PIN) |
| `/beamer` | Beamer / interaktive Tafel | Lobby, Brett, Frage, Auflösung, Endstand mit Animationen. Per Touch: Feld wählen, Antwort von vorn einloggen, Schätzung eintippen (nur mit PIN) |
| `/offline` | Plan B | Läuft komplett im Browser, Punkte von Hand, kein Server nötig |
| `/beamer-demo`, `/tablet-demo` | Vorschau | Alle Seiten zum Durchklicken ohne Spiellogik (Pfeiltasten, H blendet die Steuerleiste aus) |

Die PIN wird im Browser gespeichert. Läuft `/host` im selben Browser wie `/beamer`, ist die Tafel-Steuerung sofort frei, sonst über „🔒 Tafel-Steuerung“ am Beamer.

## Spielablauf und Wertung

1. Spielleitung wählt Fragenset und Modus und öffnet die Lobby. Die SuS geben am Tablet den Spielcode vom Beamer ein und wählen Name und Team (Team Gelb / Team Orange). Umschieben und Entfernen in der Lobby.
2. Brett: Die App schlägt 1–2 Personen des Teams am Zug vor (wer am längsten nicht vorn war). Die Spielleitung bestätigt oder ändert. Das Team wählt an der Tafel ein Feld, die Frage öffnet sich sofort.
3. Die Personen vorn sagen ihre Antwort erst nach dem Timer. Alle anderen stimmen bis dahin am Tablet ab. Die Zeit steht je Frage in der Fragendatei (`time`, sonst 45 s).
4. Antwort von vorn an der Tafel antippen (Schätzung: Feld antippen und eintippen). Danach in der Spielleitung „Weiter“: Auflösen vorn → Teamwertung → Zurück zum Brett (Zug wechselt).
   - Vorn richtig: Feldpunkte für das Team am Zug.
   - Abstimmung Auswahlfrage: Team mit dem höheren Anteil richtiger Stimmen bekommt die Feldpunkte zusätzlich, bei Gleichstand beide, bei 0 % niemand. Getrennte Tablets ohne Stimme zählen nicht, Nichtabstimmen zählt als falsch.
   - Abstimmung Schätzfrage: Team, dessen mittlere Schätzung (Median) näher an der Lösung liegt. Wer nicht schätzt, zählt nicht.
5. Modus **Klassisch** (ohne Tablets, auch mitten im Spiel umstellbar): Abstimmung mit Karten, die Spielleitung tippt nur, welches Team gewonnen hat.
6. **Bearbeiten**: Antwort vorn und Abstimmungs-Sieger jeder Runde ändern, Feld freigeben, Punkte von Hand. Alles rechnet sich neu und geht sofort an Beamer und Tablets. Falsches Feld gewählt: „Falsches Feld: zurück zum Brett“.
7. **Ton** kommt nur vom Beamer (`public/beamer/sound.js`, im Browser erzeugt; nur der Swoosh der Streifen ist eine Aufnahme aus dem SFX Kit by Wyzowl, CC0). Browser geben Ton erst nach einer Berührung frei: steht unten rechts „Ton einschalten“, einmal auf die Beamer-Seite tippen. An/aus in der Spielleitung oben rechts.
8. **Endstand** jederzeit über die Spielleitung, „Zurück zum Spiel“ bleibt möglich. „Neues Spiel“ setzt Punkte und Brett zurück, neuer Spielcode, Spieler bleiben.

Antwortformate: Single Choice (A–D) und Schätzfragen (offen; vorn richtig bei ±10 %, in der Fragendatei mit `tolerance` einstellbar). Optional je Frage: `time` (Sekunden) und `image` (Pfad zu einem Bild).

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

Neues Spiel von vorn: in der Spielleitung unter „Endstand“ → „Neues Spiel“ oder das Fragenset neu laden (Spieler bleiben). Optional `PUBLIC_URL` (Adresse, die in der Lobby angezeigt wird).

## Deploy auf dem netcup-VPS (Docker + Caddy)

Adresse: **https://quiz.lehr-planer.de** (Tablets: Startseite, Beamer: `/beamer`, Spielleitung: `/host`).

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
