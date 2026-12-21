'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../lib/game');

const set = { title: 'T', categories: [{ name: 'K', questions: [
  { points: 100, type: 'choice', question: '1+1', options: ['1', '2', '3', '4'], answer: 1 },
  { points: 200, type: 'estimate', question: 'x', answer: 1000 },
] }] };

function setup() {
  const g = G.createGame(set, 's.json');
  const a = G.addTeam(g, 'A'), b = G.addTeam(g, 'B');
  const p = (n, t) => G.joinPlayer(g, { name: n, teamId: t.id });
  return { g, a, b, a1: p('a1', a), a2: p('a2', a), a3: p('a3', a), b1: p('b1', b), b2: p('b2', b) };
}

test('vorn richtig + bessere Abstimmung', () => {
  const { g, a, b, a1, a2, a3, b1, b2 } = setup();
  G.openQuestion(g, 0, 0);
  G.setFront(g, [a1.id]);
  assert.throws(() => G.vote(g, a1.id, 1));
  G.vote(g, a2.id, 1); G.vote(g, a3.id, 1); // A: 100 %
  G.vote(g, b1.id, 1); G.vote(g, b2.id, 0); // B: 50 %
  G.resolve(g, true);
  assert.strictEqual(a.score, 200);
  assert.strictEqual(b.score, 0);
});

test('Gleichstand: beide bekommen Punkte; Nichtabstimmer zählen als falsch', () => {
  const { g, a, b, a1, a2, a3, b1 } = setup();
  G.openQuestion(g, 0, 0);
  G.setFront(g, [a1.id]);
  G.vote(g, a2.id, 1); // A: 1/2 = 50 %
  G.vote(g, b1.id, 1); // B: 1/2 = 50 %
  G.resolve(g, false);
  assert.strictEqual(a.score, 100);
  assert.strictEqual(b.score, 100);
});

test('Schätzfrage ±10 %', () => {
  const { g } = setup();
  const q = { type: 'estimate', answer: 1000 };
  assert.ok(G.isCorrect(g, q, 1100));
  assert.ok(G.isCorrect(g, q, 900));
  assert.ok(!G.isCorrect(g, q, 1101));
});

test('Lösung nicht in der Teilnehmersicht', () => {
  const { g, a2 } = setup();
  G.openQuestion(g, 0, 0);
  const v = G.publicView(g, { playerId: a2.id });
  assert.strictEqual(v.current.answer, undefined);
  assert.strictEqual(v.current.votes, undefined);
});

test('Getrennte Geräte ohne Stimme zählen nicht (abschaltbar)', () => {
  const { g, a, b, a1, a2, a3, b1, b2 } = setup();
  G.openQuestion(g, 0, 0);
  G.setFront(g, [a1.id]);
  G.vote(g, a2.id, 1); a3.connected = false; // A: 1/1 = 100 %
  G.vote(g, b1.id, 1); // B: 1/2 = 50 % (b2 verbunden, nicht abgestimmt)
  let st = G.voteStats(g);
  assert.deepStrictEqual(st.map((x) => x.percent), [100, 50]);
  G.updateSettings(g, { excludeDisconnected: false });
  st = G.voteStats(g);
  assert.deepStrictEqual(st.map((x) => x.percent), [50, 50]);
  G.updateSettings(g, { nonVoterWrong: false });
  st = G.voteStats(g);
  assert.deepStrictEqual(st.map((x) => x.percent), [100, 100]);
});

test('Timer schließt die Abstimmung', () => {
  const { g, a2 } = setup();
  G.updateSettings(g, { timerSec: 30 });
  G.openQuestion(g, 0, 0);
  assert.ok(G.votingOpen(g));
  assert.ok(!G.votingOpen(g, Date.now() + 31000));
  G.closeVoting(g);
  assert.throws(() => G.vote(g, a2.id, 1));
  G.startTimer(g);
  G.vote(g, a2.id, 1);
});
