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
