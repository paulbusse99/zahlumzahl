/* Tablet mit echtem Spielstand. Merkt sich Spielcode und Spieler im Speicher des Browsers
 * (kein Cookie), damit nach dem Neuladen niemand den Code neu eintippen muss. */
(function () {
  'use strict';
  const K = { code: 'zuzCode', player: 'zuzPlayer', pending: 'zuzPending' };
  const ls = {
    get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
    set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* privater Modus */ } }
  };
  Tablet.mount(document.getElementById('app'));
  let last = null, editing = false, codeError = false, loginError = null;

  function render() {
    if (!last) return;
    let s = { ...last };
    if (s.screen === 'code') {
      if (ls.get(K.code)) ls.set(K.code, ''); // neues Spiel: alter Code gilt nicht mehr
      s.codeError = codeError;
    } else if (editing || s.screen === 'login') {
      s = { ...s, screen: 'login', loginError };
    }
    if (s.question) s.question = { ...s.question, timerEnds: s.question.timerEnds };
    Tablet.show(s);
  }

  const conn = connect(() => ({ type: 'hello', role: 'player', playerId: ls.get(K.player), code: ls.get(K.code) }), (msg) => {
    if (msg.type === 'state') {
      const s = msg.state;
      if (s.question) {
        const old = last && last.question;
        s.question.timerEnds = Date.now() + (s.question.remainingMs || 0);
        if (old && old.id === s.question.id && old.phase === s.question.phase && s.question.phase !== 'intro' && Math.abs((old.timerEnds || 0) - s.question.timerEnds) < 1500) s.question.timerEnds = old.timerEnds;
      }
      if (s.screen !== 'code' && s.screen !== 'login' && !editing) loginError = null;
      last = s;
      document.body.classList.toggle('noanim', s.anim === false);
      render();
    } else if (msg.type === 'codeOk') {
      codeError = false; ls.set(K.code, msg.code); Tablet.codeBuf = '';
    } else if (msg.type === 'joined') {
      ls.set(K.player, msg.playerId); ls.set(K.code, msg.code);
      editing = false; loginError = null; render();
    } else if (msg.type === 'error') {
      if (msg.code === 'badCode' || /Code/.test(msg.message)) { codeError = true; Tablet.codeBuf = ''; render(); }
      else if (last && (last.screen === 'login' || editing)) { loginError = msg.message; render(); }
      else if (/vorbei|nicht möglich/.test(msg.message)) ls.set(K.pending, '');
    }
  }, { onOpen: resend });

  // Stimme merken, falls die Verbindung gerade weg ist, und beim Wiederverbinden nachschicken
  function sendVote(answer) {
    const q = last && last.question;
    if (!q) return;
    const m = { type: 'vote', answer, questionId: q.id };
    ls.set(K.pending, JSON.stringify(m));
    // Sofort anzeigen, der Server bestätigt mit dem nächsten Stand
    last = { ...last, question: { ...q, [q.type === 'estimate' ? 'input' : 'pick']: answer } };
    render();
    if (conn.send(m)) ls.set(K.pending, '');
  }
  function resend() {
    const p = ls.get(K.pending);
    if (!p) return;
    setTimeout(() => { if (conn.send(JSON.parse(p))) ls.set(K.pending, ''); }, 300);
  }

  Tablet.on = {
    code(c) { codeError = false; conn.send({ type: 'code', code: c }); },
    join(name, team) { loginError = null; conn.send({ type: 'join', name, team, playerId: ls.get(K.player), code: ls.get(K.code) }); },
    vote(i) { sendVote(i); },
    estimate(n) { sendVote(n); },
    edit() {
      editing = true;
      if (last && last.me) Tablet.login = { name: last.me.name, team: last.me.team };
      render();
    }
  };
})();
