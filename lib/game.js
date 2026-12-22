'use strict';
// Spiellogik ohne Netzwerk: Zustand, Abstimmung, Wertung, Ansichten für Beamer, Tablets und Spielleitung.
//
// Ablauf einer Frage (game.current.step):
//   open    Frage offen, Timer läuft, Tablets stimmen ab
//   input   Schätzfrage: Bildschirmtastatur am Beamer ist offen
//   locked  Antwort von vorn ist eingeloggt (an der Tafel), Abstimmung geschlossen
//   front   Antwort von vorn aufgelöst (Punkte vorn sind vergeben)
//   vote    Teamwertung aufgelöst (Punkte Abstimmung sind vergeben)
// Danach geht es mit next() zurück zum Brett, das andere Team ist dran.
//
// Punkte werden nie direkt hochgezählt, sondern immer aus den gespielten Runden (game.rounds)
// plus Korrekturen von Hand (game.manual) berechnet. So lässt sich jede Runde nachträglich bearbeiten.

const TOLERANCE_DEFAULT = 0.1; // Schätzfrage vorn: ±10 % gilt als richtig
const TIME_DEFAULT = 45; // Sekunden, wenn bei der Frage keine Zeit steht
const TEAM_NAMES = ['Team Gelb', 'Team Orange'];
const CAT_COLORS = ['#2E6680', '#E9BB66', '#E27546', '#A6352F', '#6A2231', '#45141F'];

function newId(prefix) {
  return prefix + Math.random().toString(36).slice(2, 9);
}
function newCode(old) {
  let c;
  do c = String(Math.floor(1000 + Math.random() * 9000)); while (c === old);
  return c;
}

function createGame(questionSet, setName) {
  return {
    v: 2,
    setName,
    title: questionSet.title || 'Quiz',
    subtitle: questionSet.subtitle || '',
    tolerance: typeof questionSet.tolerance === 'number' ? questionSet.tolerance : TOLERANCE_DEFAULT,
    categories: questionSet.categories.map((c) => ({ name: c.name, questions: c.questions.map((q) => ({ ...q, used: false })) })),
    code: newCode(),
    mode: 'interactive', // interactive | classic
    phase: 'lobby', // lobby | board | question | end
    teams: TEAM_NAMES.map((name) => ({ name })),
    players: {}, // id -> { id, name, team: 0|1, connected, lastFront }
    active: 0,
    frontCount: 1,
    pendingFront: null, // von der Spielleitung bestätigt; null = Vorschlag gilt
    current: null,
    seq: 0,
    rounds: [], // { cat, q, team, front: [ids], frontNames, frontAnswer, frontOk, winner }
    manual: [0, 0],
  };
}

// ---------- Hilfen ----------
function question(game, cat, q) { return game.categories[cat] && game.categories[cat].questions[q]; }
function currentQuestion(game) { return game.current ? question(game, game.current.cat, game.current.q) : null; }
function members(game, team) { return Object.values(game.players).filter((p) => p.team === team); }

function scores(game) {
  const s = [...game.manual];
  for (const r of game.rounds) {
    const pts = question(game, r.cat, r.q).points;
    if (r.frontOk) s[r.team] += pts;
    if (r.winner === 0 || r.winner === 'tie') s[0] += pts;
    if (r.winner === 1 || r.winner === 'tie') s[1] += pts;
  }
  return s;
}

function frontCorrect(game, q, answer) {
  if (answer === undefined || answer === null || answer === '') return false;
  if (q.type === 'estimate') return Math.abs(Number(answer) - q.answer) <= Math.abs(q.answer) * game.tolerance;
  return Number(answer) === q.answer;
}

// ---------- Lobby ----------
function checkCode(game, code) {
  return String(code || '').trim() === game.code;
}

function joinPlayer(game, { playerId, name, team, code }) {
  if (!checkCode(game, code)) throw new Error('Der Code stimmt nicht.');
  const t = Number(team);
  if (t !== 0 && t !== 1) throw new Error('Bitte ein Team wählen');
  const clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  if (!clean) throw new Error('Bitte Namen eingeben');
  let p = playerId && game.players[playerId];
  const twin = Object.values(game.players).find((x) => x !== p && x.team === t && x.name.toLowerCase() === clean.toLowerCase());
  if (twin) {
    // Gleicher Name im selben Team: getrennt → das ist vermutlich dasselbe Kind auf neuem Gerät
    if (twin.connected) throw new Error(`Den Namen gibt es in ${TEAM_NAMES[t]} schon.`);
    if (p && p !== twin) delete game.players[p.id];
    p = twin;
  }
  if (!p) {
    p = { id: newId('p'), name: clean, team: t, connected: true, lastFront: -1 };
    game.players[p.id] = p;
  } else Object.assign(p, { name: clean, team: t, connected: true });
  return p;
}

function moveTeam(game, playerId) {
  const p = game.players[playerId];
  if (p) p.team = 1 - p.team;
}

function balanceTeams(game) {
  const a = members(game, 0), b = members(game, 1);
  const [big, small] = a.length > b.length ? [a, 1] : [b, 0];
  let diff = Math.abs(a.length - b.length);
  for (let i = big.length - 1; diff > 1 && i >= 0; i--, diff -= 2) big[i].team = small;
}

// ---------- Leute vorn ----------
// Vorschlag: wer im aktiven Team am längsten nicht vorn war (verbundene zuerst).
function suggestFront(game) {
  const ms = members(game, game.active);
  ms.sort((x, y) => (y.connected - x.connected) || (x.lastFront - y.lastFront) || x.name.localeCompare(y.name, 'de'));
  return ms.slice(0, game.frontCount).map((p) => p.id);
}
function nextFront(game) {
  const ids = (game.pendingFront || []).filter((id) => game.players[id]);
  return game.pendingFront ? ids : suggestFront(game);
}
function setFront(game, ids) {
  const clean = [...new Set(ids || [])].filter((id) => game.players[id]);
  if (game.phase === 'question' && game.current) {
    game.current.front = clean;
    for (const id of clean) delete game.current.votes[id];
  } else game.pendingFront = clean;
}

// ---------- Frage ----------
function openQuestion(game, cat, qi, now = Date.now()) {
  if (game.phase !== 'board') throw new Error('Gerade kann kein Feld gewählt werden');
  const q = question(game, cat, qi);
  if (!q || q.used) throw new Error('Feld nicht verfügbar');
  game.seq += 1;
  const front = nextFront(game);
  // Erst „intro“: Frage steht, Antworten kommen per Klick nacheinander, dann startet ein Klick den Timer.
  game.current = { id: game.seq, cat, q: qi, front, votes: {}, step: 'intro', shown: 0, closed: false, deadline: null, frontAnswer: null, classicWinner: null };
  game.pendingFront = null;
  game.phase = 'question';
}

function votingOpen(game, now = Date.now()) {
  const c = game.current;
  if (!c || game.phase !== 'question' || game.mode !== 'interactive') return false;
  if (!['open', 'input'].includes(c.step) || c.closed) return false;
  return !(c.deadline && now > c.deadline);
}
function questionTime(game) {
  const q = currentQuestion(game);
  return ((q && q.time) || TIME_DEFAULT) * 1000;
}
function remainingMs(game, now = Date.now()) {
  const c = game.current;
  if (c && c.step === 'intro') return questionTime(game);
  if (!c || c.closed || !c.deadline) return 0;
  return Math.max(0, c.deadline - now);
}
function addTime(game, sec, now = Date.now()) {
  const c = game.current;
  if (!c || !['open', 'input'].includes(c.step)) return;
  c.closed = false;
  c.deadline = Math.max(c.deadline && c.deadline > now ? c.deadline : now, now) + sec * 1000;
}
function stopTimer(game) {
  if (game.current) { game.current.closed = true; game.current.deadline = null; }
}

// questionId: Nummer der Frage, für die das Gerät abstimmt. Passt sie nicht, ist die Stimme verspätet.
function vote(game, playerId, answer, questionId) {
  const c = game.current;
  if (questionId != null && (!c || c.id !== questionId)) throw new Error('Diese Frage ist schon vorbei');
  const p = game.players[playerId];
  if (!p || !c || !votingOpen(game) || c.front.includes(playerId)) throw new Error('Abstimmen gerade nicht möglich');
  const q = currentQuestion(game);
  if (q.type === 'estimate') {
    const n = Number(String(answer).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) throw new Error('Bitte eine Zahl eingeben');
    c.votes[playerId] = n;
  } else {
    const i = Number(answer);
    if (!(Number.isInteger(i) && i >= 0 && i < q.options.length)) throw new Error('Ungültige Antwort');
    c.votes[playerId] = i;
  }
}

// Tafel: Tastatur für die Schätzung öffnen
function openInput(game) {
  const c = game.current, q = currentQuestion(game);
  if (!c || q.type !== 'estimate' || !['open', 'locked'].includes(c.step)) throw new Error('Gerade keine Eingabe möglich');
  c.step = 'input';
}

// Tafel (oder Spielleitung): Antwort von vorn einloggen. Schließt die Abstimmung.
function setFrontAnswer(game, answer) {
  const c = game.current, q = currentQuestion(game);
  if (!c || !['open', 'input', 'locked'].includes(c.step)) throw new Error('Gerade nicht möglich');
  if (q.type === 'estimate') {
    const n = Number(answer);
    if (!Number.isFinite(n) || n < 0) throw new Error('Bitte eine Zahl eingeben');
    c.frontAnswer = n;
  } else {
    const i = Number(answer);
    if (!(Number.isInteger(i) && i >= 0 && i < q.options.length)) throw new Error('Ungültige Antwort');
    c.frontAnswer = i;
  }
  stopTimer(game);
  c.step = 'locked';
}

// Mittlere Schätzung: der Größe nach sortiert die in der Mitte, bei gerader Anzahl das Mittel der beiden mittleren.
// So verdirbt eine einzelne Quatschzahl nicht das ganze Team.
function median(vals) {
  if (!vals.length) return null;
  const s = [...vals].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Teamwertung bei Auswahlfragen: Anteil richtiger Stimmen. Basis: Teammitglieder außer vorn;
// wer getrennt ist und keine Stimme hat, zählt nicht; wer nicht abstimmt, zählt als falsch.
function voteStats(game) {
  const c = game.current, q = currentQuestion(game);
  return [0, 1].map((t) => {
    const ms = members(game, t).filter((p) => !c.front.includes(p.id));
    const has = (p) => c.votes[p.id] !== undefined;
    const base = ms.filter((p) => p.connected || has(p));
    const voted = ms.filter(has);
    if (q.type === 'estimate') {
      const vals = voted.map((p) => c.votes[p.id]);
      return { total: base.length, voted: vals.length, median: median(vals) };
    }
    const right = voted.filter((p) => c.votes[p.id] === q.answer).length;
    return { total: base.length, voted: voted.length, right, pct: base.length ? Math.round((right / base.length) * 100) : 0 };
  });
}

function computeWinner(game) {
  const c = game.current, q = currentQuestion(game);
  if (game.mode === 'classic') return c.classicWinner;
  const st = voteStats(game);
  if (q.type === 'estimate') {
    const d = st.map((s) => (s.median == null ? Infinity : Math.abs(s.median - q.answer)));
    if (d[0] === Infinity && d[1] === Infinity) return null;
    return d[0] === d[1] ? 'tie' : d[0] < d[1] ? 0 : 1;
  }
  if (st[0].pct === 0 && st[1].pct === 0) return null;
  return st[0].pct === st[1].pct ? 'tie' : st[0].pct > st[1].pct ? 0 : 1;
}

// Spielleitung: „Weiter“. Liefert den neuen Schritt.
function advance(game, now = Date.now()) {
  const c = game.current;
  if (game.phase !== 'question' || !c) throw new Error('Keine offene Frage');
  const q = currentQuestion(game);
  if (c.step === 'intro') {
    if (q.type !== 'estimate' && c.shown < q.options.length) { c.shown += 1; return 'intro'; }
    c.step = 'open';
    c.closed = false;
    c.deadline = now + questionTime(game);
    return 'open';
  }
  if (c.step === 'open' || c.step === 'input') throw new Error('Erst die Antwort von vorn einloggen');
  if (c.step === 'locked') {
    stopTimer(game);
    const front = c.front.map((id) => game.players[id]).filter(Boolean);
    for (const p of front) p.lastFront = game.seq;
    game.rounds.push({ cat: c.cat, q: c.q, team: game.active, front: c.front, frontNames: front.map((p) => p.name), frontAnswer: c.frontAnswer, frontOk: frontCorrect(game, q, c.frontAnswer), winner: undefined });
    q.used = true;
    c.step = 'front';
  } else if (c.step === 'front') {
    // Seite der Teamwertung zeigen, aufgedeckt wird erst mit dem nächsten Klick
    c.stats = voteStats(game);
    c.step = 'voteIntro';
  } else if (c.step === 'voteIntro') {
    if (game.mode === 'classic' && c.classicWinner == null) throw new Error('Erst wählen, welches Team die Abstimmung gewonnen hat');
    if (game.mode !== 'classic') c.stats = voteStats(game);
    game.rounds[game.rounds.length - 1].winner = computeWinner(game);
    c.step = 'vote';
  } else if (c.step === 'vote') {
    next(game);
    return 'board';
  }
  return c.step;
}

function setClassicWinner(game, w) {
  if (!game.current) return;
  game.current.classicWinner = w === 'tie' ? 'tie' : w === 0 || w === 1 ? w : null;
  if (game.current.step === 'vote') game.rounds[game.rounds.length - 1].winner = game.current.classicWinner;
}

function next(game) {
  game.current = null;
  game.active = 1 - game.active;
  game.pendingFront = null;
  const left = game.categories.some((c) => c.questions.some((q) => !q.used));
  game.phase = left ? 'board' : 'end';
  game.endShown = false;
}

// Falsches Feld: zurück zum Brett, Feld bleibt offen, Stimmen verfallen
function cancel(game) {
  const c = game.current;
  if (!c) return;
  if (['front', 'voteIntro', 'vote'].includes(c.step)) {
    game.rounds.pop();
    question(game, c.cat, c.q).used = false;
  }
  game.pendingFront = c.front;
  game.current = null;
  game.phase = 'board';
}

// ---------- Bearbeiten ----------
function editRound(game, i, { frontAnswer, winner }) {
  const r = game.rounds[i];
  if (!r) throw new Error('Runde nicht gefunden');
  const q = question(game, r.cat, r.q);
  if (frontAnswer !== undefined) { r.frontAnswer = q.type === 'estimate' ? Number(frontAnswer) : Number(frontAnswer); r.frontOk = frontCorrect(game, q, r.frontAnswer); }
  if (winner !== undefined) r.winner = winner === 'tie' ? 'tie' : winner === 0 || winner === 1 ? winner : null;
}
function deleteRound(game, i) {
  const r = game.rounds[i];
  if (!r) throw new Error('Runde nicht gefunden');
  if (game.current && game.current.cat === r.cat && game.current.q === r.q) throw new Error('Diese Runde läuft gerade');
  game.rounds.splice(i, 1);
  question(game, r.cat, r.q).used = false;
  if (game.phase === 'end') game.phase = 'board';
}
function adjustScore(game, team, delta) { game.manual[team] += Number(delta) || 0; }
function setScore(game, team, value) { game.manual[team] += (Number(value) || 0) - scores(game)[team]; }

function newGame(game) {
  for (const c of game.categories) for (const q of c.questions) q.used = false;
  Object.assign(game, { phase: 'lobby', current: null, rounds: [], manual: [0, 0], active: 0, pendingFront: null, code: newCode(game.code) });
  for (const p of Object.values(game.players)) p.lastFront = -1;
}

// ---------- Ansichten ----------
function cells(game) {
  const played = {};
  for (const r of game.rounds) played[r.cat + ':' + r.q] = r;
  return game.categories.map((c, ci) => c.questions.map((q, qi) => {
    const r = played[ci + ':' + qi];
    return { points: q.points, played: q.used && r ? { front: r.team, frontOk: r.frontOk, vote: r.winner ?? null } : null };
  }));
}

function beamerView(game, { url, now = Date.now() } = {}) {
  const sc = scores(game);
  const s = {
    screen: game.phase === 'question' ? 'question' : game.phase,
    title: game.subtitle || game.title, url, code: game.code, mode: game.mode, sound: game.sound !== false,
    teams: game.teams.map((t, i) => ({ name: t.name, score: sc[i] })),
    active: game.active,
    players: Object.values(game.players).map((p) => ({ id: p.id, name: p.name, team: p.team, online: p.connected })),
    categories: game.categories.map((c, i) => ({ name: c.name, color: CAT_COLORS[i % CAT_COLORS.length] })),
    cells: cells(game),
    question: null,
    endShown: game.phase === 'end' ? !!game.endShown : null,
  };
  const c = game.current, q = currentQuestion(game);
  if (c && q) {
    const shown = ['front', 'voteIntro', 'vote'].includes(c.step);
    const st = voteStats(game);
    const x = {
      id: c.id, cat: c.cat, row: c.q, points: q.points, type: q.type, text: q.question, image: q.image || null,
      phase: c.step, remainingMs: remainingMs(game, now), shown: c.step === 'intro' ? c.shown : null,
      votesIn: game.mode === 'interactive' ? `${st[0].voted + st[1].voted}/${st[0].total + st[1].total}` : null,
    };
    if (q.type === 'estimate') {
      x.input = c.frontAnswer != null ? String(c.frontAnswer) : '';
      if (shown) x.solution = q.answer;
    } else {
      x.options = q.options;
      x.pick = c.frontAnswer;
      if (shown) x.answer = q.answer;
    }
    if (shown) x.frontOk = frontCorrect(game, q, c.frontAnswer);
    if (c.step === 'vote' || c.step === 'voteIntro') {
      const r = { winner: c.step === 'vote' ? game.rounds[game.rounds.length - 1].winner : null };
      const vs = c.stats || st;
      if (game.mode === 'classic') x.vote = { classic: true, winner: r.winner };
      else if (q.type === 'estimate') { x.median = vs.map((v) => v.median); x.count = vs.map((v) => v.voted); x.vote = { winner: r.winner }; }
      else x.vote = { pct: vs.map((v) => v.pct), right: vs.map((v) => v.right), total: vs.map((v) => v.total), winner: r.winner };
    }
    s.question = x;
  }
  return s;
}

function tabletView(game, playerId, code, now = Date.now()) {
  return { ...tabletScreen(game, playerId, code, now), anim: game.tabletAnim === true };
}
function tabletScreen(game, playerId, code, now) {
  const sc = scores(game);
  const teams = game.teams.map((t, i) => ({ name: t.name, score: sc[i] }));
  const p = game.players[playerId];
  if (!p && !checkCode(game, code)) return { screen: 'code', teams, codeOk: false };
  if (!p) return { screen: 'login', teams, codeOk: true };
  const base = { me: { name: p.name, team: p.team }, teams, codeOk: true, id: p.id };
  if (game.phase === 'lobby') return { ...base, screen: 'wait' };
  if (game.phase === 'end') {
    if (!game.endShown) return { ...base, screen: 'wait', wait: { title: 'Gleich kommt der Endstand', text: 'Schau nach vorn.', scores: false } };
    return { ...base, screen: 'end' };
  }
  if (game.phase === 'board') {
    if (nextFront(game).includes(p.id) && game.pendingFront) return { ...base, screen: 'vorn' };
    return { ...base, screen: 'wait', wait: { title: 'Schau nach vorn', text: `${TEAM_NAMES[game.active]} wählt ein Feld.`, scores: true } };
  }
  const c = game.current, q = currentQuestion(game);
  if (c.front.includes(p.id) && ['open', 'input', 'locked'].includes(c.step)) return { ...base, screen: 'vorn' };
  if (game.mode === 'classic') return { ...base, screen: 'wait', wait: { title: 'Schau nach vorn', text: 'Diesmal wird mit Karten abgestimmt.', scores: true } };
  const open = votingOpen(game, now);
  const phase = c.step === 'intro' ? 'intro' : open ? 'open' : ['front', 'voteIntro', 'vote'].includes(c.step) ? 'reveal' : 'over';
  const mine = c.votes[p.id];
  const tq = {
    id: c.id, chip: `${game.categories[c.cat].name} · ${q.points}`, type: q.type, text: q.question, image: q.image || null,
    phase, remainingMs: remainingMs(game, now),
  };
  if (q.type === 'estimate') { tq.input = mine ?? null; if (phase === 'reveal') tq.answer = q.answer; }
  else { tq.options = q.options; tq.pick = mine ?? null; if (phase === 'reveal') tq.answer = q.answer; if (phase === 'intro') tq.shown = c.shown; }
  return { ...base, screen: 'question', question: tq };
}

function hostView(game, now = Date.now()) {
  const sc = scores(game);
  const c = game.current, q = currentQuestion(game);
  const roundsPlayed = [0, 0];
  for (const r of game.rounds) roundsPlayed[r.team]++;
  return {
    setName: game.setName, title: game.title, code: game.code, mode: game.mode, phase: game.phase, endShown: !!game.endShown, tabletAnim: game.tabletAnim === true, sound: game.sound !== false, tolerancePct: Math.round(game.tolerance * 100),
    teams: game.teams.map((t, i) => ({ name: t.name, score: sc[i], rounds: roundsPlayed[i] })),
    active: game.active, frontCount: game.frontCount,
    players: Object.values(game.players).map((p) => ({ id: p.id, name: p.name, team: p.team, online: p.connected, lastFront: p.lastFront }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de')),
    categories: game.categories.map((ct) => ct.name),
    cells: cells(game),
    openFields: game.categories.reduce((n, ct) => n + ct.questions.filter((x) => !x.used).length, 0),
    nextFront: nextFront(game), frontConfirmed: !!game.pendingFront,
    rounds: game.rounds.map((r) => {
      const rq = question(game, r.cat, r.q);
      return { ...r, category: game.categories[r.cat].name, points: rq.points, type: rq.type, solution: rq.answer, options: rq.options || null };
    }),
    current: c && {
      id: c.id, cat: c.cat, q: c.q, category: game.categories[c.cat].name, points: q.points, type: q.type, text: q.question,
      options: q.options || null, answer: q.answer, image: q.image || null, step: c.step, front: c.front, votes: c.votes,
      frontAnswer: c.frontAnswer, classicWinner: c.classicWinner, shown: c.shown, remainingMs: remainingMs(game, now), timerRunning: votingOpen(game, now),
      stats: voteStats(game),
    },
  };
}

module.exports = {
  TEAM_NAMES, TIME_DEFAULT, createGame, scores, frontCorrect, checkCode, joinPlayer, moveTeam, balanceTeams,
  suggestFront, nextFront, setFront, openQuestion, votingOpen, remainingMs, addTime, stopTimer, vote, openInput,
  setFrontAnswer, voteStats, computeWinner, advance, setClassicWinner, next, cancel, editRound, deleteRound,
  adjustScore, setScore, newGame, newCode, currentQuestion, beamerView, tabletView, hostView,
};
