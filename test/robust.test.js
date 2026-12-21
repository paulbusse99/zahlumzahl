'use strict';
// Belastungs- und Robustheitstest: echter Server, 30 simulierte Tablets.
// Prüft Neuverbinden, erhaltene Stimmen, verspätete Stimmen, Rückgängig und Neustart des Servers.
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const N = 30;
const ROOT = path.join(__dirname, '..');

function startServer(port, dataDir) {
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, HOST_PIN: 'pin', HEARTBEAT_MS: '500' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('läuft')) resolve(proc); });
    proc.on('exit', (c) => reject(new Error('Server beendet: ' + c)));
  });
}
function stopServer(proc) {
  return new Promise((resolve) => { proc.removeAllListeners('exit'); proc.on('exit', resolve); proc.kill('SIGTERM'); });
}

// Kleiner Client: merkt sich den letzten Zustand und wartet auf Bedingungen.
function client(port, hello) {
  const c = { state: null, msgs: [], waiters: [] };
  c.open = () => new Promise((resolve, reject) => {
    c.ws = new WebSocket(`ws://localhost:${port}/ws`);
    c.ws.on('open', () => { c.send(typeof hello === 'function' ? hello() : hello); resolve(); });
    c.ws.on('error', reject);
    c.ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      c.msgs.push(m);
      if (m.type === 'state') { c.state = m.state; c.undo = m.undo; }
      if (m.type === 'joined') c.playerId = m.playerId;
      c.waiters = c.waiters.filter((w) => !w());
    });
  });
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.until = (fn, ms = 4000) => new Promise((resolve, reject) => {
    if (fn()) return resolve();
    const t = setTimeout(() => reject(new Error('Zeitüberschreitung')), ms);
    c.waiters.push(() => { if (fn()) { clearTimeout(t); resolve(); return true; } return false; });
  });
  c.close = () => c.ws.terminate();
  return c;
}

test('30 Tablets: Abbruch, Neuverbinden, Rückgängig, Neustart', async () => {
  const port = 3900 + Math.floor(Math.random() * 500);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zuz-'));
  let proc = await startServer(port, dataDir);
  try {
    const host = client(port, { type: 'hello', role: 'host', pin: 'pin' });
    await host.open();
    const act = (action, data) => host.send({ type: 'host', action, data });
    act('addTeam', { name: 'Gelb' });
    act('addTeam', { name: 'Orange' });
    await host.until(() => host.state && host.state.teams.length === 2);
    const [gelb, orange] = host.state.teams;

    // 30 Tablets treten bei
    const players = [];
    for (let i = 0; i < N; i++) {
      const p = client(port, () => ({ type: 'hello', role: 'player', playerId: p.playerId }));
      await p.open();
      p.send({ type: 'join', name: 'Kind' + i, teamId: i % 2 ? orange.id : gelb.id });
      players.push(p);
    }
    await Promise.all(players.map((p) => p.until(() => p.playerId)));
    await host.until(() => host.state.players.filter((x) => x.connected).length === N);

    act('start');
    act('open', { cat: 0, q: 0 });
    await host.until(() => host.state.phase === 'question');
    const qid = host.state.current.id;
    const correct = host.state.current.answer;

    // Alle stimmen ab
    players.forEach((p, i) => p.send({ type: 'vote', answer: i % 3 === 0 ? correct : (correct + 1) % 4, questionId: qid }));
    await host.until(() => host.state.current.votedCount === N);

    // Alle Verbindungen brechen gleichzeitig weg …
    players.forEach((p) => p.close());
    await host.until(() => host.state.players.every((x) => !x.connected));
    // … und kommen zurück: Stimmen sind noch da
    await Promise.all(players.map((p) => p.open()));
    await host.until(() => host.state.players.filter((x) => x.connected).length === N);
    assert.strictEqual(host.state.current.votedCount, N);
    const p0 = players[0];
    await p0.until(() => p0.state && p0.state.current && p0.state.current.myVote === correct);

    // Verspätete Stimme für eine alte Frage wird verworfen
    p0.send({ type: 'vote', answer: (correct + 1) % 4, questionId: qid - 1 });
    await p0.until(() => p0.msgs.some((m) => m.type === 'error' && /vorbei/.test(m.message)));
    assert.strictEqual(host.state.current.votes[p0.playerId], correct);

    // Auflösen, dann Rückgängig: Punkte sind wieder weg, Frage wieder offen
    act('resolve', { frontCorrect: true });
    await host.until(() => host.state.phase === 'reveal');
    assert.ok(host.state.teams.some((t) => t.score > 0));
    act('undo');
    await host.until(() => host.state.phase === 'question');
    assert.ok(host.state.teams.every((t) => t.score === 0));
    assert.strictEqual(host.state.players.length, N);

    // Server neu starten: Spielstand und Stimmen überleben
    act('resolve', { frontCorrect: true });
    await host.until(() => host.state.phase === 'reveal');
    const scores = host.state.teams.map((t) => t.score);
    await new Promise((r) => setTimeout(r, 500)); // Speichern abwarten
    players.forEach((p) => p.close());
    host.close();
    await stopServer(proc);
    proc = await startServer(port, dataDir);
    const host2 = client(port, { type: 'hello', role: 'host', pin: 'pin' });
    await host2.open();
    await host2.until(() => host2.state);
    assert.deepStrictEqual(host2.state.teams.map((t) => t.score), scores);
    assert.strictEqual(host2.state.phase, 'reveal');
    assert.strictEqual(Object.keys(host2.state.current.votes).length, N);
    assert.ok(!fs.existsSync(path.join(dataDir, 'state.json.tmp')));
    host2.close();
  } finally {
    await stopServer(proc);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
