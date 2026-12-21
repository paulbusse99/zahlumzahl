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

## Deploy auf dem eigenen Linux-Server

Die App braucht nur Node.js ≥ 20 und einen Reverse Proxy für HTTPS auf der Subdomain. Der Proxy muss WebSockets durchreichen (Pfad `/ws`).

### Variante A: Docker Compose

```bash
git clone git@github.com:paulbusse99/zahlumzahl.git && cd zahlumzahl
cp .env.example .env && nano .env     # HOST_PIN setzen
docker compose up -d --build
```

Fragensätze in `questions/` lassen sich danach ohne Neubau ändern (Volume), ein Neustart reicht: `docker compose restart`.

### Variante B: systemd ohne Docker

```bash
sudo useradd --system --home /opt/zahlumzahl zahlumzahl
sudo git clone https://github.com/paulbusse99/zahlumzahl.git /opt/zahlumzahl
cd /opt/zahlumzahl && sudo npm ci --omit=dev && sudo chown -R zahlumzahl: /opt/zahlumzahl
echo "HOST_PIN=bitte-aendern" | sudo tee /etc/zahlumzahl.env
sudo cp deploy/zahlumzahl.service /etc/systemd/system/
sudo systemctl enable --now zahlumzahl
```

### Reverse Proxy

Beispiele in `deploy/`: `nginx.conf` (mit WebSocket-Headern, HTTPS per certbot) und `Caddyfile` (HTTPS automatisch).

## Plan B ohne Tablets

`/offline` braucht keinen WebSocket. Fragensatz vom Server laden (PIN) oder eine JSON-Datei auswählen. Ohne Netz: den Ordner `public/` auf den Laptop kopieren, `offline.html` öffnen und die JSON-Datei per Dateiauswahl laden. Der Spielstand liegt im Browser (localStorage).
