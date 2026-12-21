/* Demo-Ablauf für die Tablet-Ansicht (noch ohne Spiellogik).
 * Weiter/Zurück über die Leiste unten oder ← →, H blendet die Leiste aus.
 * Eingaben (Code, Name, Team, Antwort, Schätzung) wirken wie im echten Spiel. */
(function () {
  'use strict';

  const TRI = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 220"><polygon points="30,190 270,190 110,30" fill="#fff" stroke="#22282B" stroke-width="5" stroke-linejoin="round"/>' +
    '<text x="62" y="176" font-family="Rubik,sans-serif" font-size="26" font-weight="700" fill="#22282B">50°</text>' +
    '<text x="212" y="176" font-family="Rubik,sans-serif" font-size="26" font-weight="700" fill="#22282B">35°</text>' +
    '<text x="102" y="78" font-family="Rubik,sans-serif" font-size="30" font-weight="800" fill="#E27546">?</text></svg>');

  const base = () => ({
    me: { name: 'Lotta', team: 0 },
    teams: [{ name: 'Team Gelb', score: 900 }, { name: 'Team Orange', score: 1200 }]
  });
  const Q = {
    short: { chip: 'Plus & Minus · 500', type: 'choice', text: '−7 + 12 − (−3) = ?', options: ['8', '2', '−8', '22'], answer: 0 },
    long: { chip: 'Rätsel · 400', type: 'choice', text: 'Ein Schneemann ist 1,80 m groß. Jeden Tag schmilzt er um ein Drittel seiner aktuellen Größe. Wie groß ist er nach zwei Tagen?', options: ['80 cm', '60 cm', '1,20 m', 'Er ist nach zwei Tagen ganz geschmolzen'], answer: 0 },
    img: { chip: 'Geometrie · 300', type: 'choice', text: 'Wie groß ist der dritte Winkel?', image: TRI, options: ['95°', '85°', '105°', '90°'], answer: 0 },
    est: { chip: 'Schätzen · 500', type: 'estimate', text: 'Wie viele Minuten sind es von Heiligabend 0 Uhr bis Neujahr 0 Uhr?', answer: 11520 }
  };

  let st = {};          // Eingaben der Demo (Code, Name, Stimme …)
  const question = (key, extra) => ({ ...Q[key], phase: 'open', pick: st.pick ?? null, input: st.input ?? null, timerEnds: Date.now() + 45000, ...extra });

  const steps = [
    ['Spielcode', () => ({ screen: 'code', codeError: st.codeError })],
    ['Anmelden', () => ({ screen: 'login', loginError: st.loginError })],
    ['Warten: Du bist dabei', () => ({ screen: 'wait' })],
    ['Frage offen', () => ({ screen: 'question', question: question('short') })],
    ['Zeit ist um', () => ({ screen: 'question', question: question('short', { phase: 'over' }) })],
    ['Auflösung', () => ({ screen: 'question', question: question('short', { phase: 'reveal' }) })],
    ['Warten zwischen Fragen', () => ({ screen: 'wait', wait: { title: 'Schau nach vorn', text: 'Team Orange wählt ein Feld.', scores: true } })],
    ['Frage mit langem Text', () => ({ screen: 'question', question: question('long') })],
    ['Frage mit Bild', () => ({ screen: 'question', question: question('img') })],
    ['Schätzfrage', () => ({ screen: 'question', question: question('est') })],
    ['Schätzfrage: Zeit ist um', () => ({ screen: 'question', question: question('est', { phase: 'over' }) })],
    ['Schätzfrage: Auflösung', () => ({ screen: 'question', question: question('est', { phase: 'reveal' }) })],
    ['Du bist vorn dran', () => ({ screen: 'vorn' })],
    ['Endstand', () => ({ screen: 'end', teams: [{ name: 'Team Gelb', score: 3400 }, { name: 'Team Orange', score: 2900 }] })]
  ];
  const resetPer = [3, 7, 8, 9];   // bei diesen Schritten beginnt eine neue Frage
  let i = 0;

  function go(n) {
    n = Math.max(0, Math.min(steps.length - 1, n));
    if (n !== i && resetPer.includes(n)) { st.pick = null; st.input = null; }
    i = n;
    const s = { ...base(), ...steps[i][1]() };
    if (st.name) s.me = { name: st.name, team: st.team };
    s.anim = true;
    Tablet.show(s);
    document.getElementById('demo-step').textContent = `${i + 1}/${steps.length} · ${steps[i][0]}`;
  }

  Tablet.on = {
    code(c) { if (c === '4812') { st.codeError = false; Tablet.codeBuf = ''; go(1); } else { st.codeError = true; Tablet.codeBuf = ''; go(0); } },
    join(name, team) {
      if (name.toLowerCase() === 'ben' && team === 1) { st.loginError = 'Den Namen gibt es in Team Orange schon.'; go(1); return; }
      st.loginError = null; st.name = name; st.team = team; go(2);
    },
    vote(k) { st.pick = k; go(i); },
    estimate(v) { st.input = v; go(i); },
    edit() { go(1); }
  };

  document.getElementById('demo').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.go === 'next') go(i + 1);
    else if (b.dataset.go === 'prev') go(i - 1);
    else if (b.dataset.go === 'conn') { const c = document.getElementById('conn'); c.classList.add('bad'); setTimeout(() => c.classList.remove('bad'), 3000); }
  });
  addEventListener('keydown', (e) => {
    if (e.target.matches && e.target.matches('input')) return;
    if (e.key === 'ArrowRight') go(i + 1);
    else if (e.key === 'ArrowLeft') go(i - 1);
    else if (e.key === 'h' || e.key === 'H') document.getElementById('demo').classList.toggle('off');
  });

  const start = Number(new URLSearchParams(location.search).get('step'));
  i = -1; go(start ? start - 1 : 0);
})();
