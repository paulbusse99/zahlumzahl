/* Demo-Ablauf für die Beamer-Ansicht (noch ohne Spiellogik).
 * Tasten: → weiter (mit Animation), ← zurück (ohne Animation), R Seite neu zeichnen wie nach
 * einem Verbindungsabbruch, H Steuerleiste ein/aus. */
(function () {
  'use strict';

  const CATS = [
    { name: 'Plus & Minus', color: '#2E6680' }, { name: 'Mal & Geteilt', color: '#E9BB66' },
    { name: 'KlaPPS', color: '#E27546' }, { name: 'Geometrie', color: '#A6352F' },
    { name: 'Rätsel', color: '#6A2231' }, { name: 'Schätzen', color: '#45141F' }
  ];
  const NAMES = [['Lea', 'Finn', 'Emma', 'Noah', 'Lina', 'Elias', 'Clara', 'Paula', 'Theo', 'Mila', 'Anton'],
    ['Mia', 'Ben', 'Jonas', 'Sophie', 'Leon', 'Hanna', 'Paul', 'Marie', 'Felix', 'Ida', 'Karl']];

  const variant = { front: true, vote: 1, estFront: true, est: 0 };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function base() {
    const cells = CATS.map(() => [100, 200, 300, 400, 500].map((points) => ({ points, played: null })));
    // einige schon gespielte Felder
    cells[0][0].played = { front: 0, frontOk: true, vote: 0 };
    cells[1][0].played = { front: 1, frontOk: false, vote: 1 };
    cells[2][1].played = { front: 0, frontOk: true, vote: 'tie' };
    cells[3][0].played = { front: 1, frontOk: true, vote: 1 };
    cells[4][2].played = { front: 0, frontOk: false, vote: 0 };
    const players = [];
    NAMES.forEach((ns, team) => ns.forEach((name) => players.push({ id: name, name, team, online: name !== 'Theo' })));
    return {
      screen: 'lobby', title: 'Weihnachtsquiz Klasse 7', url: 'quiz.lehr-planer.de', code: '4812',
      teams: [{ name: 'Team Gelb', score: 900 }, { name: 'Team Orange', score: 1200 }],
      active: 1, players, categories: CATS, cells, question: null
    };
  }

  function steps() {
    const out = [];
    const s = base();
    const push = (label, fn) => { fn(s); out.push([label, clone(s)]); };

    push('Lobby', () => {});
    push('Lobby: Lotta kommt dazu', (s) => s.players.push({ id: 'Lotta', name: 'Lotta', team: 0, online: true }));
    push('Spielbrett', (s) => { s.screen = 'board'; });

    // Auswahlfrage
    push('Feld öffnet die Frage', (s) => {
      s.screen = 'question';
      s.question = { cat: 0, row: 4, points: 500, type: 'choice', text: '−3/4 + 1/2 − (−1/8) = ?',
        options: ['1/8', '−1/8', '−5/8', '3/8'], answer: 1, phase: 'intro', shown: 0, remainingMs: 45000, votesIn: '0/22' };
    });
    for (let k = 1; k <= 4; k++) push(`Antwort ${'ABCD'[k - 1]} einblenden`, (s) => { s.question.shown = k; });
    push('Timer startet', (s) => { s.question.phase = 'open'; s.question.votesIn = '9/22'; s.question.timerEnds = Date.now() + 30000; });
    push('Timer abgelaufen', (s) => { s.question.votesIn = '22/22'; s.question.timerEnds = 0; });
    push('Vorn loggt B ein', (s) => { s.question.phase = 'locked'; s.question.pick = variant.front ? 1 : 0; });
    push('Auflösung vorn', (s) => {
      s.question.phase = 'front'; s.question.frontOk = variant.front;
      if (variant.front) s.teams[1].score += 500;
    });
    push('Seite Abstimmung', (s) => {
      const V = { 0: { pct: [80, 50], right: [4, 2], total: [5, 4] }, 1: { pct: [40, 75], right: [2, 3], total: [5, 4] }, tie: { pct: [60, 60], right: [3, 3], total: [5, 5] } }[variant.vote];
      s.question.phase = 'voteIntro'; s.question.vote = { ...V, winner: null };
    });
    push('Auflösung Abstimmung', (s) => {
      const V = { 0: { pct: [80, 50], right: [4, 2], total: [5, 4] }, 1: { pct: [40, 75], right: [2, 3], total: [5, 4] }, tie: { pct: [60, 60], right: [3, 3], total: [5, 5] } }[variant.vote];
      s.question.phase = 'vote'; s.question.vote = { ...V, winner: variant.vote };
      if (variant.vote === 0 || variant.vote === 'tie') s.teams[0].score += 500;
      if (variant.vote === 1 || variant.vote === 'tie') s.teams[1].score += 500;
    });
    push('Zurück zum Brett', (s) => {
      s.screen = 'board';
      s.cells[0][4].played = { front: 1, frontOk: variant.front, vote: variant.vote };
      s.active = 0;
    });

    // Schätzfrage
    push('Feld öffnet die Schätzfrage', (s) => {
      s.screen = 'question';
      s.question = { cat: 5, row: 1, points: 200, type: 'estimate', text: 'Wie viele Minuten sind es vom 1. Dezember bis Neujahr 0 Uhr?',
        solution: 44640, phase: 'intro', remainingMs: 60000, votesIn: '0/22' };
    });
    push('Timer startet', (s) => { s.question.phase = 'open'; s.question.votesIn = '11/22'; s.question.timerEnds = Date.now() + 45000; });
    push('Schätzung eintippen (Tastatur antippen)', (s) => { s.question.phase = 'input'; s.question.votesIn = '22/22'; s.question.timerEnds = 0; s.question.input = ''; });
    push('Schätzung eingeloggt', (s) => { s.question.phase = 'locked'; s.question.input = String(variant.estFront ? 42000 : 30000); });
    push('Auflösung vorn', (s) => {
      s.question.phase = 'front'; s.question.frontOk = variant.estFront;
      if (variant.estFront) s.teams[0].score += 200;
    });
    push('Seite Mittlere Schätzung', (s) => {
      s.question.phase = 'voteIntro'; s.question.median = [0, 0]; s.question.count = [5, 4]; s.question.vote = { winner: null };
    });
    push('Auflösung Mittlere Schätzung', (s) => {
      const A = { 0: [43100, 38800], 1: [36200, 45900], tie: [42000, 47280] }[variant.est];
      s.question.phase = 'vote'; s.question.median = A; s.question.count = [5, 4]; s.question.vote = { winner: variant.est };
      if (variant.est === 0 || variant.est === 'tie') s.teams[0].score += 200;
      if (variant.est === 1 || variant.est === 'tie') s.teams[1].score += 200;
    });
    push('Zurück zum Brett', (s) => {
      s.screen = 'board';
      s.cells[5][1].played = { front: 0, frontOk: variant.estFront, vote: variant.est };
      s.active = 1;
    });
    push('Endstand (noch verdeckt)', (s) => { s.screen = 'end'; s.endShown = false; });
    push('Endstand aufdecken', (s) => { s.endShown = true; });
    return out;
  }

  let list = steps(), i = 0;
  const label = document.getElementById('demo-step');

  function go(n, live) {
    i = Math.max(0, Math.min(list.length - 1, n));
    const st = clone(list[i][1]);
    if (st.question && st.question.timerEnds) st.question.timerEnds = Date.now() + (st.question.type === 'estimate' ? 45000 : 30000);
    Beamer.show(st, { live });
    label.textContent = `${i + 1}/${list.length} · ${list[i][0]}`;
  }

  // Schätzung per Bildschirmtastatur: OK springt mit der Eingabe weiter
  Beamer.onSubmitEstimate = (value) => {
    const next = list[i + 1] && list[i + 1][1];
    if (!next || !next.question || next.question.phase !== 'locked') return;
    variant.estFront = Math.abs(value - 44640) <= 4464;
    list = steps();
    list[i + 1][1].question.input = String(value);
    go(i + 1, true);
  };

  function setVariant(key, value) {
    variant[key] = value;
    list = steps();
    go(i, false);
    document.querySelectorAll(`[data-v="${key}"]`).forEach((b) => b.classList.toggle('on', String(variant[key]) === b.dataset.val));
  }

  document.getElementById('demo').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.go === 'next') go(i + 1, true);
    else if (b.dataset.go === 'prev') go(i - 1, false);
    else if (b.dataset.go === 'redraw') go(i, false);
    else if (b.dataset.v) setVariant(b.dataset.v, b.dataset.val === 'true' ? true : b.dataset.val === 'false' ? false : b.dataset.val === 'tie' ? 'tie' : Number(b.dataset.val));
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === ' ') go(i + 1, true);
    else if (e.key === 'ArrowLeft') go(i - 1, false);
    else if (e.key === 'r' || e.key === 'R') go(i, false);
    else if (e.key === 'h' || e.key === 'H') document.getElementById('demo').classList.toggle('off');
    else return;
    e.preventDefault();
  });
  document.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', String(variant[b.dataset.v]) === b.dataset.val));

  const start = Number(new URLSearchParams(location.search).get('step'));
  go(start ? start - 1 : 0, false);
})();
