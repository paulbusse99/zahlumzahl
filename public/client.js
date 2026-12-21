// Gemeinsame Hilfsfunktionen: WebSocket mit automatischem Neuverbinden.
// Neuverbinden mit wachsender Pause und Zufallsanteil, damit nach einem WLAN-Aussetzer
// nicht alle Tablets in derselben Sekunde anklopfen.
function connect(hello, onMessage, { onOpen } = {}) {
  let ws, tries = 0, timer = null;
  const api = {
    send: (m) => { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; },
    get connected() { return !!ws && ws.readyState === 1; },
  };
  function open() {
    clearTimeout(timer);
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => { tries = 0; setStatus(true); api.send(typeof hello === 'function' ? hello() : hello); if (onOpen) onOpen(); };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      setStatus(false);
      const base = Math.min(10000, 500 * 2 ** tries++);
      timer = setTimeout(open, base * (0.5 + Math.random()));
    };
  }
  // Tablet wacht auf oder WLAN ist zurück: sofort neu verbinden statt auf den Timer zu warten.
  const wake = () => { if (!api.connected) { tries = 0; open(); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  window.addEventListener('online', wake);
  open();
  return api;
}
// Verbindungsanzeige: erst nach 2 s ohne Verbindung einblenden, damit kurze Aussetzer nicht flackern.
let _statusTimer = null;
function setStatus(ok) {
  const el = document.getElementById('conn');
  if (!el) return;
  clearTimeout(_statusTimer);
  if (ok) { el.textContent = 'verbunden'; el.className = 'ok'; return; }
  _statusTimer = setTimeout(() => { el.textContent = 'Verbindung wird wiederhergestellt …'; el.className = 'bad'; }, 2000);
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
function fmtNum(n) { return Number(n).toLocaleString('de-DE'); }
function answerText(q) {
  if (q.answer === undefined) return '';
  return q.type === 'estimate' ? `${fmtNum(q.answer)}${q.unit ? ' ' + q.unit : ''}` : `${LETTERS[q.answer]}: ${q.options[q.answer]}`;
}
// Spielbrett rendern (für Spielleitung und Beamer)
function renderBoard(el, state, onPick) {
  const cols = state.board.length;
  el.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  let html = state.board.map((c) => `<div class="cat">${esc(c.name)}</div>`).join('');
  const rows = Math.max(...state.board.map((c) => c.questions.length));
  for (let r = 0; r < rows; r++) {
    state.board.forEach((c, ci) => {
      const q = c.questions[r];
      if (!q) { html += '<div></div>'; return; }
      html += `<button class="cell ${q.used ? 'used' : ''}" data-c="${ci}" data-q="${r}" ${q.used || !onPick ? 'disabled' : ''}>${q.used ? '' : q.points}</button>`;
    });
  }
  el.innerHTML = html;
  if (onPick) el.querySelectorAll('.cell:not(.used)').forEach((b) => (b.onclick = () => onPick(+b.dataset.c, +b.dataset.q)));
}
function renderScores(el, state) {
  el.innerHTML = state.teams.map((t) => `<div class="team ${t.id === state.activeTeamId ? 'active' : ''}"><span>${esc(t.name)}</span><b>${t.score}</b></div>`).join('');
}
// Countdown für das Abstimmen. remainingMs kommt vom Server (unabhängig von der Geräteuhr).
let _cdTimer = null;
function runCountdown(el, q) {
  clearInterval(_cdTimer);
  if (!q || !q.votingOpen) { el.textContent = q && q.votingOpen === false ? 'Abstimmung beendet' : ''; return; }
  if (q.remainingMs == null) { el.textContent = ''; return; }
  const end = Date.now() + q.remainingMs;
  const tick = () => {
    const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    el.textContent = s > 0 ? `noch ${s} s` : 'Abstimmung beendet';
    if (s <= 0) clearInterval(_cdTimer);
  };
  tick();
  _cdTimer = setInterval(tick, 250);
}

// PIN-Abfrage als eigenes Fenster in der Seite (prompt() wird in manchen Browsern/Apps unterdrückt)
function askPin(text, done, canCancel) {
  if (document.getElementById('pinAsk')) return;
  const w = document.createElement('div');
  w.id = 'pinAsk';
  w.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(16,24,28,.7);display:flex;align-items:center;justify-content:center;font-family:Rubik,sans-serif';
  w.innerHTML = '<form style="background:#fff;color:#22282B;border:5px solid #22282B;border-radius:16px;box-shadow:0 6px 0 #22282B;padding:24px;display:flex;flex-direction:column;gap:14px;min-width:300px">' +
    '<b style="font-size:20px"></b>' +
    '<input type="password" autocomplete="current-password" inputmode="text" style="font:600 24px Rubik,sans-serif;padding:10px 12px;border:3px solid #22282B;border-radius:10px">' +
    '<div style="display:flex;gap:10px;justify-content:flex-end">' +
    (canCancel ? '<button type="button" data-x style="font:600 16px Rubik,sans-serif;padding:10px 16px;border:3px solid #22282B;border-radius:10px;background:#fff;cursor:pointer">Abbrechen</button>' : '') +
    '<button type="submit" style="font:700 16px Rubik,sans-serif;padding:10px 20px;border:3px solid #22282B;border-radius:10px;background:#22282B;color:#fff;cursor:pointer">OK</button></div></form>';
  w.querySelector('b').textContent = text;
  const f = w.querySelector('form'), inp = w.querySelector('input');
  f.addEventListener('submit', (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; w.remove(); done(v); });
  const x = w.querySelector('[data-x]'); if (x) x.addEventListener('click', () => w.remove());
  document.body.appendChild(w);
  setTimeout(() => inp.focus(), 50);
}
