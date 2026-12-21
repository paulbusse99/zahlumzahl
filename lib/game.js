'use strict';
// Spiellogik ohne Netzwerk: Zustand, Abstimmung, Wertung.

const TOLERANCE_DEFAULT = 0.1; // Schätzfragen: ±10 %

// Einstellungen der Spielleitung (in /host umschaltbar)
const DEFAULT_SETTINGS = {
  excludeDisconnected: true, // getrennte Geräte ohne Stimme zählen nicht mit
  nonVoterWrong: true, // wer nicht abstimmt, zählt als falsch (sonst: nur abgegebene Stimmen)
  timerSec: 0, // Zeit fürs Abstimmen in Sekunden, 0 = aus
};

function newId(prefix) {
  return prefix + Math.random().toString(36).slice(2, 9);
}

function createGame(questionSet, setName) {
  return {
    setName,
    title: questionSet.title || 'Quiz',
    tolerance: typeof questionSet.tolerance === 'number' ? questionSet.tolerance : TOLERANCE_DEFAULT,
    categories: questionSet.categories.map((c) => ({
      name: c.name,
      questions: c.questions.map((q) => ({ ...q, used: false })),
    })),
    phase: 'lobby', // lobby | board | question | reveal | end
    teams: [], // { id, name, score }
    players: {}, // id -> { id, name, teamId, connected }
    activeTeamIdx: 0,
    frontCount: 1, // 1 oder 2 Personen vorn
    settings: { ...DEFAULT_SETTINGS },
    current: null, // { id, cat, q, frontIds: [], votes: { playerId: answer }, result }
    seq: 0, // fortlaufende Nummer der geöffneten Fragen (für verspätete Stimmen)
    log: [],
  };
}

function addTeam(game, name) {
  const team = { id: newId('t'), name: String(name || '').trim() || `Team ${game.teams.length + 1}`, score: 0 };
  game.teams.push(team);
  return team;
}

function removeTeam(game, teamId) {
  game.teams = game.teams.filter((t) => t.id !== teamId);
  for (const p of Object.values(game.players)) if (p.teamId === teamId) p.teamId = null;
  if (game.activeTeamIdx >= game.teams.length) game.activeTeamIdx = 0;
}

function joinPlayer(game, { playerId, name, teamId }) {
  const team = game.teams.find((t) => t.id === teamId);
  if (!team) throw new Error('Team nicht gefunden');
  const cleanName = String(name || '').trim().slice(0, 30);
  if (!cleanName) throw new Error('Bitte Namen eingeben');
  let p = playerId && game.players[playerId];
  if (!p) {
    p = { id: newId('p'), name: cleanName, teamId, connected: true };
    game.players[p.id] = p;
  } else {
    Object.assign(p, { name: cleanName, teamId, connected: true });
  }
  return p;
}

function activeTeam(game) {
  return game.teams[game.activeTeamIdx] || null;
}

function openQuestion(game, cat, qi) {
  const q = game.categories[cat] && game.categories[cat].questions[qi];
  if (!q || q.used) throw new Error('Feld nicht verfügbar');
  game.seq = (game.seq || 0) + 1;
  game.current = { id: game.seq, cat, q: qi, frontIds: [], votes: {}, result: null, closed: false, deadline: null };
  game.phase = 'question';
  startTimer(game);
}

function startTimer(game, now = Date.now()) {
  if (!game.current) return;
  const sec = game.settings.timerSec;
  game.current.closed = false;
  game.current.deadline = sec > 0 ? now + sec * 1000 : null;
}

function closeVoting(game) {
  if (game.current) { game.current.closed = true; game.current.deadline = null; }
}

function votingOpen(game, now = Date.now()) {
  const c = game.current;
  return !!(c && game.phase === 'question' && !c.closed && !(c.deadline && now > c.deadline));
}

function currentQuestion(game) {
  if (!game.current) return null;
  return game.categories[game.current.cat].questions[game.current.q];
}

function setFront(game, ids) {
  if (!game.current) return;
  game.current.frontIds = ids.slice(0, game.frontCount);
  for (const id of game.current.frontIds) delete game.current.votes[id];
}

function canVote(game, playerId) {
  const p = game.players[playerId];
  return !!(p && p.teamId && votingOpen(game) && !game.current.frontIds.includes(playerId));
}

// questionId (optional): Nummer der Frage, für die das Gerät abstimmt.
// Passt sie nicht zur aktuellen Frage, ist die Stimme verspätet und wird verworfen.
function vote(game, playerId, answer, questionId) {
  if (questionId != null && (!game.current || game.current.id !== questionId)) throw new Error('Diese Frage ist schon vorbei');
  if (!canVote(game, playerId)) throw new Error('Abstimmen gerade nicht möglich');
  const q = currentQuestion(game);
  if (q.type === 'estimate') {
    const n = Number(String(answer).replace(',', '.'));
    if (!Number.isFinite(n)) throw new Error('Bitte eine Zahl eingeben');
    game.current.votes[playerId] = n;
  } else {
    const i = Number(answer);
    if (!(i >= 0 && i < q.options.length)) throw new Error('Ungültige Antwort');
    game.current.votes[playerId] = i;
  }
}

function isCorrect(game, q, answer) {
  if (answer === undefined || answer === null) return false;
  if (q.type === 'estimate') return Math.abs(answer - q.answer) <= Math.abs(q.answer) * game.tolerance;
  return answer === q.answer;
}

// Prozentsatz richtiger Abstimmungen je Team.
// Basis: Teammitglieder außer den Personen vorn.
// - excludeDisconnected: wer getrennt ist und keine Stimme hat, zählt nicht mit.
// - nonVoterWrong: wer nicht abstimmt, zählt als falsch; sonst zählen nur abgegebene Stimmen.
function voteStats(game) {
  const q = currentQuestion(game);
  const { excludeDisconnected, nonVoterWrong } = game.settings;
  const front = game.current ? game.current.frontIds : [];
  const votes = game.current.votes;
  return game.teams.map((t) => {
    const members = Object.values(game.players).filter((p) => p.teamId === t.id && !front.includes(p.id));
    const hasVote = (p) => votes[p.id] !== undefined;
    const disconnected = members.filter((p) => !p.connected && !hasVote(p)).length;
    let base = excludeDisconnected ? members.filter((p) => p.connected || hasVote(p)) : members;
    if (!nonVoterWrong) base = base.filter(hasVote);
    const voted = members.filter(hasVote).length;
    const correct = members.filter((p) => isCorrect(game, q, votes[p.id])).length;
    const percent = base.length ? Math.round((correct / base.length) * 1000) / 10 : 0;
    return { teamId: t.id, members: members.length, base: base.length, disconnected, voted, correct, percent };
  });
}

// Auflösen: frontCorrect = Spielleitung hat Lösung vorn als richtig gewertet.
function resolve(game, frontCorrect) {
  if (game.phase !== 'question') throw new Error('Keine offene Frage');
  closeVoting(game);
  const q = currentQuestion(game);
  const stats = voteStats(game);
  const active = activeTeam(game);
  const awards = [];
  if (frontCorrect && active) awards.push({ teamId: active.id, points: q.points, reason: 'vorn' });
  const max = Math.max(0, ...stats.map((s) => s.percent));
  if (max > 0) {
    for (const s of stats) if (s.percent === max) awards.push({ teamId: s.teamId, points: q.points, reason: 'Abstimmung' });
  }
  for (const a of awards) {
    const t = game.teams.find((x) => x.id === a.teamId);
    if (t) t.score += a.points;
  }
  q.used = true;
  game.current.result = { frontCorrect: !!frontCorrect, stats, awards };
  game.log.push({ cat: game.current.cat, q: game.current.q, activeTeamId: active && active.id, awards });
  game.phase = 'reveal';
  return game.current.result;
}

function nextTurn(game) {
  game.current = null;
  if (game.teams.length) game.activeTeamIdx = (game.activeTeamIdx + 1) % game.teams.length;
  const left = game.categories.some((c) => c.questions.some((q) => !q.used));
  game.phase = left ? 'board' : 'end';
}

function updateSettings(game, patch) {
  const s = game.settings;
  if ('excludeDisconnected' in patch) s.excludeDisconnected = !!patch.excludeDisconnected;
  if ('nonVoterWrong' in patch) s.nonVoterWrong = !!patch.nonVoterWrong;
  if ('timerSec' in patch) s.timerSec = Math.max(0, Math.min(600, Math.round(Number(patch.timerSec) || 0)));
}

function adjustScore(game, teamId, delta) {
  const t = game.teams.find((x) => x.id === teamId);
  if (t) t.score += Number(delta) || 0;
}

// Sicht für Teilnehmer: ohne Lösungen, ohne fremde Stimmen.
function publicView(game, { forHost = false, playerId = null } = {}) {
  const q = currentQuestion(game);
  const reveal = game.phase === 'reveal' || forHost;
  return {
    title: game.title,
    setName: game.setName,
    phase: game.phase,
    tolerance: game.tolerance,
    frontCount: game.frontCount,
    settings: game.settings,
    activeTeamId: activeTeam(game) && activeTeam(game).id,
    teams: game.teams,
    players: Object.values(game.players).map((p) => ({ id: p.id, name: p.name, teamId: p.teamId, connected: p.connected })),
    board: game.categories.map((c) => ({ name: c.name, questions: c.questions.map((x) => ({ points: x.points, used: x.used })) })),
    current: q && {
      id: game.current.id,
      cat: game.current.cat,
      q: game.current.q,
      category: game.categories[game.current.cat].name,
      points: q.points,
      type: q.type,
      question: q.question,
      options: q.options || null,
      unit: q.unit || null,
      frontIds: game.current.frontIds,
      votedCount: Object.keys(game.current.votes).length,
      votingOpen: votingOpen(game),
      remainingMs: game.current.deadline && votingOpen(game) ? game.current.deadline - Date.now() : null,
      answer: reveal ? q.answer : undefined,
      votes: forHost ? game.current.votes : undefined,
      myVote: playerId != null ? game.current.votes[playerId] : undefined,
      stats: forHost || game.phase === 'reveal' ? voteStats(game) : undefined,
      result: game.current.result,
    },
  };
}

module.exports = {
  DEFAULT_SETTINGS, startTimer, closeVoting, votingOpen, updateSettings,
  createGame, addTeam, removeTeam, joinPlayer, activeTeam, openQuestion, currentQuestion,
  setFront, canVote, vote, isCorrect, voteStats, resolve, nextTurn, adjustScore, publicView,
};
