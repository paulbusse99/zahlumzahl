'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const G = require('./lib/game');
const { validateSet } = require('./lib/validate');

const PORT = Number(process.env.PORT) || 3000;
const HOST_PIN = process.env.HOST_PIN || ''; // leer = keine PIN (nur lokal sinnvoll)
const QUESTIONS_DIR = process.env.QUESTIONS_DIR || path.join(__dirname, 'questions');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DEFAULT_SET = process.env.QUESTIONS || 'klasse7-weihnachten.json';
const STATE_FILE = path.join(DATA_DIR, 'state.json');

// ---------- Fragensätze ----------
function listSets() {
  return fs.readdirSync(QUESTIONS_DIR).filter((f) => f.endsWith('.json')).sort();
}
function loadSet(name) {
  if (!listSets().includes(name)) throw new Error('Fragensatz nicht gefunden: ' + name);
  const data = JSON.parse(fs.readFileSync(path.join(QUESTIONS_DIR, name), 'utf8'));
  const errors = validateSet(data);
  if (errors.length) throw new Error('Fragensatz fehlerhaft: ' + errors.join('; '));
  return data;
}

// ---------- Zustand ----------
let game;
try {
  game = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  for (const p of Object.values(game.players)) p.connected = false;
  game.settings = { ...G.DEFAULT_SETTINGS, ...game.settings };
  console.log('Spielstand geladen aus', STATE_FILE);
} catch {
  game = G.createGame(loadSet(DEFAULT_SET), DEFAULT_SET);
}
// Speichern: erst in eine Zwischendatei, dann umbenennen. So liegt nie eine halb geschriebene Datei vor.
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}

// Rückgängig: vor jeder Aktion der Spielleitung wird der Stand gemerkt (nur im Speicher).
// Spieler und ihr Verbindungsstatus bleiben beim Zurücknehmen erhalten.
const UNDO_MAX = 30;
const undoStack = [];
function undoAvailable() { return undoStack.length; }
function undo() {
  const snap = undoStack.pop();
  if (!snap) throw new Error('Nichts zum Rückgängigmachen');
  const restored = JSON.parse(snap);
  restored.players = game.players;
  game = restored;
}

// ---------- HTTP (statische Dateien) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const PUBLIC = path.join(__dirname, 'public');

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (p === '/healthz') return res.end('ok');
  // Fragensätze für die Offline-Version (enthalten Lösungen, daher nur mit PIN)
  if (p.startsWith('/questions/')) {
    if (HOST_PIN && url.searchParams.get('pin') !== HOST_PIN) { res.writeHead(403); return res.end('PIN falsch'); }
    const name = p.slice('/questions/'.length);
    if (name === '') { res.writeHead(200, { 'Content-Type': MIME['.json'] }); return res.end(JSON.stringify(listSets())); }
    if (!listSets().includes(name)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    return fs.createReadStream(path.join(QUESTIONS_DIR, name)).pipe(res);
  }
  if (p === '/') p = '/index.html';
  if (!path.extname(p)) p += '.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(400); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Nicht gefunden'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws' });

function send(ws, type, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...payload }));
}
// Timer: bei Ablauf einmal neu senden, damit alle Ansichten „Abstimmung beendet“ zeigen
let timerHandle = null;
function scheduleTimer() {
  clearTimeout(timerHandle);
  const d = game.current && game.current.deadline;
  if (d && game.phase === 'question') timerHandle = setTimeout(broadcast, Math.max(0, d - Date.now()) + 50);
}

function broadcast() {
  scheduleTimer();
  for (const ws of wss.clients) {
    if (ws.role === 'host') send(ws, 'state', { state: G.publicView(game, { forHost: true }), sets: listSets(), undo: undoAvailable() });
    else if (ws.role === 'board') send(ws, 'state', { state: G.publicView(game) });
    else if (ws.role === 'player') send(ws, 'state', { state: G.publicView(game, { playerId: ws.playerId }), me: game.players[ws.playerId] || null });
    else send(ws, 'state', { state: G.publicView(game) });
  }
  save();
}

const hostActions = {
  addTeam: ({ name }) => G.addTeam(game, name),
  removeTeam: ({ teamId }) => G.removeTeam(game, teamId),
  renameTeam: ({ teamId, name }) => { const t = game.teams.find((x) => x.id === teamId); if (t) t.name = String(name).slice(0, 30); },
  kickPlayer: ({ playerId }) => { delete game.players[playerId]; },
  setFrontCount: ({ n }) => { game.frontCount = n === 2 ? 2 : 1; },
  setActiveTeam: ({ teamId }) => { const i = game.teams.findIndex((t) => t.id === teamId); if (i >= 0) game.activeTeamIdx = i; },
  start: () => { if (!game.teams.length) throw new Error('Erst Teams anlegen'); game.phase = 'board'; },
  open: ({ cat, q }) => G.openQuestion(game, cat, q),
  setFront: ({ ids }) => G.setFront(game, ids || []),
  settings: (patch) => G.updateSettings(game, patch),
  closeVoting: () => G.closeVoting(game),
  restartTimer: () => G.startTimer(game),
  cancel: () => { game.current = null; game.phase = 'board'; },
  resolve: ({ frontCorrect }) => G.resolve(game, frontCorrect),
  next: () => G.nextTurn(game),
  adjust: ({ teamId, delta }) => G.adjustScore(game, teamId, delta),
  loadSet: ({ name, keepTeams }) => {
    const fresh = G.createGame(loadSet(name), name);
    if (keepTeams) { fresh.teams = game.teams.map((t) => ({ ...t, score: 0 })); fresh.players = game.players; }
    game = fresh;
  },
};

// Verbindungsprüfung: alle 15 s ein Ping; wer nicht antwortet, gilt als getrennt.
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS) || 15000;
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_MS);

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    try {
      switch (msg.type) {
        case 'hello': {
          if (msg.role === 'host') {
            if (HOST_PIN && msg.pin !== HOST_PIN) return send(ws, 'error', { message: 'PIN falsch', fatal: true });
            ws.role = 'host';
          } else if (msg.role === 'board') {
            ws.role = 'board';
          } else {
            ws.role = 'player';
            if (msg.playerId && game.players[msg.playerId]) {
              ws.playerId = msg.playerId;
              game.players[msg.playerId].connected = true;
            }
          }
          return broadcast();
        }
        case 'join': {
          const p = G.joinPlayer(game, { playerId: ws.playerId || msg.playerId, name: msg.name, teamId: msg.teamId });
          ws.role = 'player';
          ws.playerId = p.id;
          send(ws, 'joined', { playerId: p.id });
          return broadcast();
        }
        case 'vote': {
          G.vote(game, ws.playerId, msg.answer, msg.questionId);
          return broadcast();
        }
        case 'host': {
          if (ws.role !== 'host') throw new Error('Nur für die Spielleitung');
          if (msg.action === 'undo') { undo(); return broadcast(); }
          const fn = hostActions[msg.action];
          if (!fn) throw new Error('Unbekannte Aktion');
          const before = JSON.stringify(game);
          fn(msg.data || {});
          if (JSON.stringify(game) !== before) { undoStack.push(before); if (undoStack.length > UNDO_MAX) undoStack.shift(); }
          return broadcast();
        }
      }
    } catch (e) {
      send(ws, 'error', { message: e.message });
    }
  });
  ws.on('close', () => {
    if (ws.playerId && game.players[ws.playerId]) {
      const stillOpen = [...wss.clients].some((c) => c !== ws && c.playerId === ws.playerId);
      if (!stillOpen) { game.players[ws.playerId].connected = false; broadcast(); }
    }
  });
});

// Beim Herunterfahren (z. B. docker stop) den Stand sofort sichern.
function saveNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(game));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (e) { console.error('Speichern fehlgeschlagen:', e.message); }
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { clearTimeout(saveTimer); saveNow(); process.exit(0); });

server.listen(PORT, () => {
  console.log(`Zahl um Zahl läuft auf http://localhost:${PORT}`);
  if (!HOST_PIN) console.log('Hinweis: HOST_PIN ist nicht gesetzt, die Spielleitung ist ungeschützt.');
});
