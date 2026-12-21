/* Beamer mit echtem Spielstand. Touch an der Tafel: Feld wählen, Antwort von vorn einloggen,
 * Schätzung eintippen. Alles andere steuert die Spielleitung. */
(function () {
  'use strict';
  const PIN_KEY = 'zuzPin';
  Beamer.mount(document.getElementById('stage'));
  const toast = (t) => { const el = document.getElementById('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => { el.style.display = 'none'; }, 3000); };
  // Freischalten auch per Adresse: /beamer?pin=1234 (praktisch an der Tafel)
  const qp = new URLSearchParams(location.search).get('pin');
  if (qp) { localStorage.setItem(PIN_KEY, qp.trim()); history.replaceState(null, '', location.pathname); }
  // Hinweis, solange der Browser den Ton noch sperrt (verschwindet nach der ersten Berührung)
  const soundHint = () => { document.getElementById('snd').hidden = !Sound.on || Sound.ready; };
  Sound.onChange = soundHint;
  Sound.unlock();
  let first = true;
  const conn = connect(() => ({ type: 'hello', role: 'beamer', pin: localStorage.getItem(PIN_KEY) || '' }), (msg) => {
    if (msg.type === 'state') {
      const s = msg.state;
      if (s.question) {
        const old = Beamer.cur && Beamer.cur.question;
        // Timerende aus der Restzeit vom Server (unabhängig von der Uhr des Geräts)
        s.question.timerEnds = Date.now() + (s.question.remainingMs || 0);
        if (old && old.id === s.question.id && old.phase === s.question.phase && s.question.phase !== 'intro' && Math.abs((old.timerEnds || 0) - s.question.timerEnds) < 1500) s.question.timerEnds = old.timerEnds;
      }
      Beamer.control = msg.control;
      document.body.classList.toggle('ctl', !!msg.control);
      document.getElementById('lock').hidden = msg.control;
      Sound.on = s.sound !== false;
      if (!Sound.on) Sound.stop();
      soundHint();
      Beamer.show(s, { live: !first });
      first = false;
    } else if (msg.type === 'error') toast(msg.message);
  }, { onOpen: () => { first = true; } });
  const act = (action, data) => conn.send({ type: 'beamer', action, data });
  Beamer.onPick = (cat, q) => act('pick', { cat, q });
  Beamer.onFrontAnswer = (answer) => act('frontAnswer', { answer });
  Beamer.onOpenInput = () => act('openInput');
  Beamer.onSubmitEstimate = (answer) => act('frontAnswer', { answer });
  Beamer.onLocked = () => toast('Tafel-Steuerung gesperrt: unten links „🔒 Tafel-Steuerung“ antippen und die PIN eingeben.');
  document.getElementById('lock').onclick = () => {
    askPin('PIN der Spielleitung (Tafel-Steuerung):', (pin) => { localStorage.setItem(PIN_KEY, pin); location.reload(); }, true);
  };
})();
