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
const DEFAULT_SET = process.env.QUESTIONS || 'klasse7-weihnachten-set1.json';
const STATE_FILE = path.join(DATA_DIR, 'state.json');

// ---------- Fragensätze ----------
function listSets() {
  return fs.readdirSync(QUESTIONS_DIR).filter((f) => f.endsWith('.json')).sort();
}
// Für die Spielleitung: Dateiname + Titel (Titel lesbarer als der Dateiname)
let setCache = { key: '', list: [] };
function setInfo() {
  const names = listSets(), key = names.join('|');
  if (setCache.key !== key) {
    setCache = { key, list: names.map((name) => {
      try { const d = JSON.parse(fs.readFileSync(path.join(QUESTIONS_DIR, name), 'utf8')); return { name, title: [d.title, d.subtitle].filter(Boolean).join(' – ') || name }; }
      catch { return { name, title: name }; }
    }) };
  }
  return setCache.list;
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
  if (game.v !== 2) throw new Error('alter Spielstand');
  for (const p of Object.values(game.players)) p.connected = false;
  console.log('Spielstand geladen aus', STATE_FILE);
} catch {
  game = G.createGame(loadSet(DEFAULT_SET), DEFAULT_SET);
}
const PUBLIC_URL = process.env.PUBLIC_URL || '';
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
  restored.sound = game.sound; // Tonschalter ist kein Spielzug
  game = restored;
}

// ---------- HTTP (statische Dateien) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wav': 'audio/wav' };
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
  if (p === '/') p = '/tablet.html';
  if (!path.extname(p)) p += '.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(400); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Nicht gefunden'); }
    // no-cache: Browser fragt jedes Mal nach, ob es neu ist; nach einem Update kommt so sicher der neue Stand
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws' });

function send(ws, type, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...payload }));
}
// Timer: bei Ablauf einmal neu senden, damit alle Ansichten „Zeit ist um“ zeigen
let timerHandle = null;
function scheduleTimer() {
  clearTimeout(timerHandle);
  const c = game.current;
  // Nur solange die Zeit noch läuft: sonst würde jeder Broadcast sofort den nächsten auslösen (Dauerschleife)
  if (c && c.deadline && !c.closed && game.phase === 'question' && c.deadline > Date.now()) timerHandle = setTimeout(broadcast, c.deadline - Date.now() + 50);
}

function stateFor(ws) {
  if (ws.role === 'host') return { state: G.hostView(game), sets: setInfo(), undo: undoAvailable() };
  if (ws.role === 'beamer') return { state: G.beamerView(game, { url: PUBLIC_URL || ws.hostHeader }), control: !!ws.auth };
  return { state: G.tabletView(game, ws.playerId, ws.code) };
}
function broadcast() {
  scheduleTimer();
  for (const ws of wss.clients) if (ws.role) send(ws, 'state', stateFor(ws));
  save();
}

// Aktionen der Spielleitung (und der Tafel). Vor jeder Aktion wird der Stand für „Rückgängig“ gemerkt.
const hostActions = {
  mode: ({ mode }) => { game.mode = mode === 'classic' ? 'classic' : 'interactive'; },
  tabletAnim: ({ on }) => { game.tabletAnim = !!on; },
  sound: ({ on }) => { game.sound = !!on; }, // Ton am Beamer
  tolerance: ({ pct }) => { const n = Number(pct); if (!(n >= 0 && n <= 100)) throw new Error('Bitte 0–100 %'); game.tolerance = n / 100; },
  newCode: () => { game.code = G.newCode(game.code); },
  loadSet: ({ name }) => {
    const fresh = G.createGame(loadSet(name), name);
    fresh.players = game.players; fresh.mode = game.mode; fresh.code = game.code; fresh.sound = game.sound;
    for (const p of Object.values(fresh.players)) p.lastFront = -1;
    game = fresh;
  },
  start: () => { game.phase = 'board'; },
  kick: ({ playerId }) => { delete game.players[playerId]; },
  kickAll: () => { game.players = {}; game.code = G.newCode(game.code); if (game.phase === 'board') game.pendingFront = null; },
  moveTeam: ({ playerId }) => G.moveTeam(game, playerId),
  balance: () => G.balanceTeams(game),
  setActive: ({ team }) => { game.active = team === 1 ? 1 : 0; if (game.phase === 'board') game.pendingFront = null; },
  frontCount: ({ n }) => { game.frontCount = n === 2 ? 2 : 1; },
  setFront: ({ ids }) => G.setFront(game, ids),
  pick: ({ cat, q }) => G.openQuestion(game, cat, q),
  openInput: () => G.openInput(game),
  frontAnswer: ({ answer }) => G.setFrontAnswer(game, answer),
  addTime: ({ sec }) => G.addTime(game, Number(sec) || 15),
  stopTimer: () => G.stopTimer(game),
  classicWinner: ({ winner }) => G.setClassicWinner(game, winner),
  advance: () => G.advance(game),
  cancel: () => G.cancel(game),
  editRound: ({ i, frontAnswer, winner }) => G.editRound(game, i, { frontAnswer, winner }),
  deleteRound: ({ i }) => G.deleteRound(game, i),
  adjust: ({ team, delta }) => G.adjustScore(game, team, delta),
  setScore: ({ team, value }) => G.setScore(game, team, value),
  end: () => { if (game.current) G.cancel(game); game.phase = 'end'; game.endShown = false; },
  showEnd: () => { if (game.phase !== 'end') throw new Error('Erst den Endstand zeigen'); game.endShown = true; },
  resume: () => { game.phase = game.categories.some((c) => c.questions.some((q) => !q.used)) ? 'board' : 'end'; if (game.phase === 'end') throw new Error('Alle Felder sind gespielt'); },
  newGame: () => G.newGame(game),
};
// Was die Tafel (Beamer per Touch) darf
const BEAMER_ACTIONS = new Set(['pick', 'openInput', 'frontAnswer']);

function runAction(action, data) {
  if (action === 'undo') return undo();
  const fn = hostActions[action];
  if (!fn) throw new Error('Unbekannte Aktion');
  const before = JSON.stringify(game);
  fn(data || {});
  if (action !== 'sound' && JSON.stringify(game) !== before) { undoStack.push(before); if (undoStack.length > UNDO_MAX) undoStack.shift(); }
}

// Verbindungsprüfung: alle 15 s ein Ping; wer nicht antwortet, gilt als getrennt.
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS) || 15000;
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_MS);

const pinOk = (pin) => !HOST_PIN || pin === HOST_PIN;

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.hostHeader = req.headers.host || '';
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    try {
      switch (msg.type) {
        case 'hello': {
          if (msg.role === 'host') {
            if (!pinOk(msg.pin)) return send(ws, 'error', { message: 'PIN falsch', fatal: true });
            ws.role = 'host';
          } else if (msg.role === 'beamer') {
            ws.role = 'beamer';
            ws.auth = pinOk(msg.pin);
            if (msg.pin && !ws.auth) send(ws, 'error', { message: 'PIN falsch – Tafel-Steuerung bleibt gesperrt.', code: 'badPin' });
          } else {
            ws.role = 'player';
            ws.code = msg.code || '';
            if (msg.playerId && game.players[msg.playerId]) {
              ws.playerId = msg.playerId;
              game.players[msg.playerId].connected = true;
            }
          }
          return broadcast();
        }
        case 'code': {
          if (!G.checkCode(game, msg.code)) return send(ws, 'error', { message: 'Der Code stimmt nicht.', code: 'badCode' });
          ws.code = String(msg.code);
          send(ws, 'codeOk', { code: ws.code });
          return send(ws, 'state', stateFor(ws));
        }
        case 'join': {
          const p = G.joinPlayer(game, { playerId: ws.playerId || msg.playerId, name: msg.name, team: msg.team, code: msg.code || ws.code });
          ws.role = 'player';
          ws.playerId = p.id;
          ws.code = game.code;
          send(ws, 'joined', { playerId: p.id, code: game.code });
          return broadcast();
        }
        case 'vote': {
          G.vote(game, ws.playerId, msg.answer, msg.questionId);
          return broadcast();
        }
        case 'beamer': {
          if (ws.role !== 'beamer' || !ws.auth) throw new Error('Steuern an der Tafel nur mit PIN');
          if (!BEAMER_ACTIONS.has(msg.action)) throw new Error('Nicht erlaubt');
          runAction(msg.action, msg.data);
          return broadcast();
        }
        case 'host': {
          if (ws.role !== 'host') throw new Error('Nur für die Spielleitung');
          runAction(msg.action, msg.data);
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
