'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../lib/game');

const set = {
  title: 'T',
  categories: [
    { name: 'K1', questions: [{ points: 100, type: 'choice', question: '1+1', options: ['1', '2', '3', '4'], answer: 1, time: 30 }] },
    { name: 'K2', questions: [{ points: 200, type: 'estimate', question: 'Wie viel?', answer: 1000 }] },
  ],
};

// Feld öffnen und durch die Einblende-Schritte bis zum laufenden Timer klicken
function go(g, cat, q, now = Date.now()) {
  G.openQuestion(g, cat, q, now);
  while (g.current.step === 'intro') G.advance(g, now);
}

function setup() {
  const g = G.createGame(set, 's.json');
  const p = (name, team) => G.joinPlayer(g, { name, team, code: g.code });
  const a1 = p('A1', 0), a2 = p('A2', 0), a3 = p('A3', 0), b1 = p('B1', 1), b2 = p('B2', 1);
  g.phase = 'board';
  return { g, a1, a2, a3, b1, b2 };
}

test('Spielcode wird geprüft', () => {
  const g = G.createGame(set, 's.json');
  assert.throws(() => G.joinPlayer(g, { name: 'X', team: 0, code: '0000' }), /Code/);
  assert.equal(G.tabletView(g, null, '0000').screen, 'code');
  assert.equal(G.tabletView(g, null, g.code).screen, 'login');
});

test('Gleicher Name: verbunden = Fehler, getrennt = Wiedererkennung', () => {
  const { g, a1 } = setup();
  assert.throws(() => G.joinPlayer(g, { name: 'a1', team: 0, code: g.code }), /schon/);
  a1.connected = false;
  const again = G.joinPlayer(g, { name: 'A1', team: 0, code: g.code });
  assert.equal(again.id, a1.id);
});

test('Ablauf Auswahlfrage: vorn richtig + Abstimmung', () => {
  const { g, a1, a2, a3, b1, b2 } = setup();
  assert.deepEqual(G.nextFront(g), [a1.id]); // Vorschlag: alphabetisch, noch niemand vorn
  go(g, 0, 0);
  assert.deepEqual(g.current.front, [a1.id]);
  assert.throws(() => G.vote(g, a1.id, 1), /nicht möglich/);
  G.vote(g, a2.id, 1); G.vote(g, a3.id, 1); // Gelb 2/2 = 100 %
  G.vote(g, b1.id, 1); G.vote(g, b2.id, 0); // Orange 1/2 = 50 %
  assert.throws(() => G.advance(g), /vorn/);
  G.setFrontAnswer(g, 1);
  assert.throws(() => G.vote(g, a2.id, 2), /nicht möglich/);
  assert.equal(G.advance(g), 'front');
  assert.deepEqual(G.scores(g), [100, 0]);
  assert.equal(G.advance(g), 'voteIntro');
  assert.deepEqual(G.scores(g), [100, 0]); // Seite steht, noch nicht aufgedeckt
  assert.equal(G.advance(g), 'vote');
  assert.deepEqual(G.scores(g), [200, 0]);
  const bv = G.beamerView(g);
  assert.deepEqual(bv.question.vote.pct, [100, 50]);
  assert.equal(G.advance(g), 'board');
  assert.equal(g.active, 1);
  assert.equal(a1.lastFront, 1);
});

test('Schätzfrage: mittlere Schätzung näher dran gewinnt', () => {
  const { g, a2, a3, b2 } = setup();
  g.active = 1; // vorn: B1
  go(g, 1, 0);
  G.vote(g, a2.id, 900); G.vote(g, a3.id, 1300); // Gelb: Mitte 1100
  G.vote(g, b2.id, '1.050'); // Orange: Mitte 1050
  G.openInput(g);
  G.setFrontAnswer(g, 1080); // ±10 % → richtig
  G.advance(g); G.advance(g); G.advance(g);
  const r = g.rounds[0];
  assert.equal(r.frontOk, true);
  assert.equal(r.winner, 1);
  assert.deepEqual(G.scores(g), [0, 400]);
});

test('Schätzfrage: eine Quatschzahl verdirbt das Team nicht (Median)', () => {
  const { g, a2, a3, b2 } = setup();
  const a4 = G.joinPlayer(g, { name: 'A4', team: 0, code: g.code });
  g.active = 1; // vorn: B1
  go(g, 1, 0);
  G.vote(g, a2.id, 990); G.vote(g, a3.id, 999999999999); G.vote(g, a4.id, 1010);
  G.vote(g, b2.id, 1500);
  G.setFrontAnswer(g, 5000);
  G.advance(g); G.advance(g); G.advance(g);
  assert.deepEqual(G.beamerView(g).question.median, [1010, 1500]);
  assert.equal(g.rounds[0].winner, 0);
});

test('Lösung erst nach dem Auflösen sichtbar', () => {
  const { g, a2 } = setup();
  go(g, 0, 0);
  assert.equal(G.beamerView(g).question.answer, undefined);
  assert.equal(G.tabletView(g, a2.id).question.answer, undefined);
  G.setFrontAnswer(g, 0);
  assert.equal(G.beamerView(g).question.answer, undefined);
  G.advance(g);
  assert.equal(G.beamerView(g).question.answer, 1);
  assert.equal(G.tabletView(g, a2.id).question.answer, 1);
});

test('Getrennte ohne Stimme zählen nicht, Nichtabstimmer zählen als falsch', () => {
  const { g, a2, a3, b1 } = setup();
  go(g, 0, 0); // vorn: A1
  G.vote(g, a2.id, 1); a3.connected = false; // Gelb 1/1
  G.vote(g, b1.id, 1); // Orange 1/2 (B2 verbunden, ohne Stimme)
  const st = G.voteStats(g);
  assert.deepEqual([st[0].pct, st[1].pct], [100, 50]);
});

test('Timer, +15 s und verspätete Stimmen', () => {
  const { g, a2 } = setup();
  const t0 = Date.now();
  go(g, 0, 0, t0);
  assert.ok(G.votingOpen(g, t0 + 29000));
  assert.ok(!G.votingOpen(g, t0 + 31000));
  G.addTime(g, 15, t0 + 31000);
  assert.ok(G.votingOpen(g, t0 + 40000));
  assert.throws(() => G.vote(g, a2.id, 1, 99), /vorbei/);
});

test('Klassisch: Spielleitung wählt den Sieger, Tablets warten', () => {
  const { g, a2 } = setup();
  g.mode = 'classic';
  go(g, 0, 0);
  assert.equal(G.tabletView(g, a2.id).screen, 'wait');
  G.setFrontAnswer(g, 1); G.advance(g); G.advance(g);
  assert.throws(() => G.advance(g), /Team/);
  G.setClassicWinner(g, 'tie'); G.advance(g);
  assert.deepEqual(G.scores(g), [200, 100]);
});

test('Bearbeiten, Punkte von Hand, Feld freigeben', () => {
  const { g } = setup();
  go(g, 0, 0); G.setFrontAnswer(g, 1); G.advance(g); G.advance(g); G.advance(g); G.advance(g);
  assert.deepEqual(G.scores(g), [100, 0]); // vorn richtig, Abstimmung: niemand gestimmt → kein Sieger
  G.editRound(g, 0, { frontAnswer: 2, winner: 1 });
  assert.deepEqual(G.scores(g), [0, 100]);
  G.adjustScore(g, 0, 50); G.setScore(g, 1, 500);
  assert.deepEqual(G.scores(g), [50, 500]);
  G.deleteRound(g, 0);
  assert.equal(g.categories[0].questions[0].used, false);
  assert.deepEqual(G.scores(g), [50, 400]);
});

test('Falsches Feld: zurück zum Brett, Feld bleibt offen', () => {
  const { g, a2 } = setup();
  go(g, 0, 0); G.vote(g, a2.id, 1);
  G.cancel(g);
  assert.equal(g.phase, 'board');
  assert.equal(g.categories[0].questions[0].used, false);
  go(g, 0, 0);
  assert.deepEqual(g.current.votes, {});
});

test('Vorn bestätigt: Tablet zeigt „vorn“, Vorschlag wechselt', () => {
  const { g, a1, a2 } = setup();
  G.setFront(g, [a2.id]);
  assert.equal(G.tabletView(g, a2.id).screen, 'vorn');
  assert.equal(G.tabletView(g, a1.id).screen, 'wait');
  go(g, 0, 0);
  assert.deepEqual(g.current.front, [a2.id]);
});

test('Einblenden: Antworten nacheinander, Timer erst per Klick', () => {
  const { g, a2 } = setup();
  const t0 = Date.now();
  G.openQuestion(g, 0, 0, t0);
  assert.equal(g.current.step, 'intro');
  assert.ok(!G.votingOpen(g, t0));
  assert.throws(() => G.vote(g, a2.id, 1), /nicht möglich/);
  assert.throws(() => G.setFrontAnswer(g, 1), /nicht möglich/);
  assert.equal(G.beamerView(g).question.shown, 0);
  for (let k = 1; k <= 4; k++) { G.advance(g, t0); assert.equal(G.beamerView(g).question.shown, k); }
  assert.equal(G.tabletView(g, a2.id, null, t0).question.phase, 'intro');
  assert.equal(G.advance(g, t0 + 5000), 'open');
  assert.ok(G.votingOpen(g, t0 + 34000));
  assert.ok(!G.votingOpen(g, t0 + 36000)); // 30 s ab Timerstart
});

test('Endstand: erst Seite, dann aufdecken', () => {
  const { g, a2 } = setup();
  go(g, 0, 0); G.setFrontAnswer(g, 1); G.advance(g); G.advance(g); G.advance(g); G.advance(g);
  go(g, 1, 0); G.openInput(g); G.setFrontAnswer(g, 5); G.advance(g); G.advance(g); G.advance(g);
  G.advance(g); // letzte Frage → Endstand
  assert.equal(g.phase, 'end');
  assert.equal(G.beamerView(g).endShown, false);
  assert.equal(G.tabletView(g, a2.id).screen, 'wait');
  g.endShown = true;
  assert.equal(G.tabletView(g, a2.id).screen, 'end');
});

test('Schätzspanne änderbar', () => {
  const { g } = setup();
  const q = g.categories[1].questions[0]; // Lösung 1000
  assert.equal(G.frontCorrect(g, q, 1150), false);
  g.tolerance = 0.2;
  assert.equal(G.frontCorrect(g, q, 1150), true);
  assert.equal(G.hostView(g).tolerancePct, 20);
});

test('Animationen auf Tablets einschaltbar', () => {
  const { g, a2 } = setup();
  assert.equal(G.tabletView(g, a2.id).anim, false); // Standard: aus
  g.tabletAnim = true;
  assert.equal(G.tabletView(g, a2.id).anim, true);
  assert.equal(G.hostView(g).tabletAnim, true);
});

test('Ton am Beamer: Standard an, abschaltbar, auf Tablets kein Thema', () => {
  const g = G.createGame(set, 's.json');
  assert.equal(G.beamerView(g).sound, true);
  assert.equal(G.hostView(g).sound, true);
  g.sound = false;
  assert.equal(G.beamerView(g).sound, false);
  assert.equal(G.hostView(g).sound, false);
  assert.equal('sound' in G.tabletView(g, 'x', g.code), false);
});
