// Gemeinsame Hilfsfunktionen: WebSocket mit automatischem Neuverbinden.
function connect(hello, onMessage) {
  let ws;
  let api = { send: (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m)) };
  function open() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => { setStatus(true); api.send(typeof hello === 'function' ? hello() : hello); };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => { setStatus(false); setTimeout(open, 1500); };
  }
  open();
  return api;
}
function setStatus(ok) {
  const el = document.getElementById('conn');
  if (el) { el.textContent = ok ? 'verbunden' : 'getrennt …'; el.className = ok ? 'ok' : 'bad'; }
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
