/* Zahl um Zahl – Tablet-Ansicht. Zeichnet nur aus einem Zustandsobjekt (Tablet.show(state)).
 *
 * Zustand (vorläufig, wird beim Anbinden an die Spiellogik festgezurrt):
 * {
 *   screen: 'code' | 'login' | 'wait' | 'question' | 'vorn' | 'end',
 *   codeError, loginError,
 *   me: { name, team },                      // team: 0 = Gelb, 1 = Orange
 *   teams: [{ name, score }, { name, score }],
 *   wait: { title, text, scores },            // Warten
 *   question: { chip, type: 'choice'|'estimate', text, image, options, answer,
 *               phase: 'intro' | 'open' | 'over' | 'reveal', pick, input, timerEnds }
 * }
 * Ereignisse: Tablet.on = { code(c), join(name, team), vote(i), estimate(n), edit() }
 */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (s) => esc(s).replace(/(\d+(?:,\d+)?)\/(\d+(?:,\d+)?)/g, '<span class="frac"><span>$1</span><span>$2</span></span>');
  const num = (n) => Number(n).toLocaleString('de-DE');
  const LOGO = 'beamer/logo.svg';
  const band = '<div class="band" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
  const dots = '<div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>';

  const qSize = (t, img) => { const n = String(t).length; return img ? (n < 60 ? 5 : 4) : n < 30 ? 9 : n < 80 ? 6.2 : n < 160 ? 4.8 : 3.8; };
  const oSize = (opts) => { const n = Math.max(...opts.map((o) => String(o).length)); return n < 7 ? 5.4 : n < 16 ? 4.4 : n < 30 ? 3.6 : 3; };

  function top(s) {
    const t = s.teams[s.me.team];
    return `<div class="top"><img src="${LOGO}" alt="Zahl um Zahl"><span class="me t${s.me.team}">${esc(s.me.name)} <span>· ${esc(t.name)}</span></span></div>`;
  }
  const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  function led(v) { return `<span class="led">${esc(v)}</span>`; }
  function scores(s) {
    return `<div class="scores">${s.teams.map((t, i) => `<span class="score t${i}">${esc(t.name)} <span class="led" data-sc="${i}">${esc(t.score)}</span></span>`).join('')}</div>`;
  }

  const screens = {
    code(s) {
      const v = Tablet.codeBuf;
      const boxes = [0, 1, 2, 3].map((i) => `<span class="${i === v.length && !s.codeError ? 'cur' : ''}">${esc(v[i] || '')}</span>`).join('');
      return `<div class="logo-big"><img src="${LOGO}" alt="Zahl um Zahl"></div><div class="card" style="align-items:center;gap:4vmin">` +
        `<h2>Spielcode eingeben</h2><label class="codes${s.codeError ? ' bad' : ''}">${boxes}` +
        `<input id="code" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" aria-label="Spielcode" value="${esc(v)}"></label>` +
        (s.codeError ? '<p class="err">Der Code stimmt nicht.</p>' : '') + '</div>';
    },
    login(s) {
      const L = Tablet.login;
      const ok = L.name.trim() && L.team != null;
      return `<div class="logo-big"><img src="${LOGO}" alt="Zahl um Zahl"></div><div class="card">` +
        `<h2>Mitspielen</h2><span class="lbl">Dein Name</span>` +
        `<input class="big" id="name" maxlength="30" placeholder="z. B. Lotta" autocomplete="off" value="${esc(L.name)}">` +
        `<span class="lbl" style="margin-top:1.4vmin">Dein Team</span>` +
        `<div class="teams${L.team != null ? ' chosen' : ''}">${s.teams.map((t, i) => `<button type="button" class="teambtn t${i}${L.team === i ? ' sel' : ''}" data-team="${i}">${esc(t.name)}</button>`).join('')}</div>` +
        `<div class="spacer"></div>${s.loginError ? `<p class="err">${esc(s.loginError)}</p>` : ''}` +
        `<button type="button" class="go" id="join"${ok ? '' : ' disabled'}>Los geht’s</button></div>`;
    },
    wait(s) {
      const w = s.wait || {};
      return top(s) + `<div class="card center"><h1>${esc(w.title || 'Du bist dabei!')}</h1><p>${esc(w.text || 'Gleich geht es los.').replace(/\n/g, '<br>')}</p>${dots}${w.scores ? scores(s) : ''}</div>` +
        `<button type="button" class="gear${Tablet.gearOpen ? ' open' : ''}" id="gear" aria-label="Einstellungen" aria-expanded="${Tablet.gearOpen}">${GEAR}</button>` +
        (Tablet.gearOpen ? `<div class="shade" id="gearShade"></div><div class="gearpop" role="dialog" aria-label="Einstellungen">` +
          `<p class="who"><b>${esc(s.me.name)}</b> · ${esc(s.teams[s.me.team].name)}</p>` +
          '<button type="button" class="go" id="edit">Name oder Team ändern</button>' +
          '<button type="button" class="close" id="gearClose">Schließen</button></div>' : '');
    },
    vorn(s) {
      return top(s) + '<div class="card center"><h1>Du bist vorn dran!</h1><p>Geh nach vorn und schreib eure Antwort auf.<br>Dein Tablet macht solange Pause.</p></div>';
    },
    end(s) {
      const [a, b] = s.teams.map((t) => t.score);
      const win = a === b ? 'tie' : a > b ? 0 : 1;
      const rows = s.teams.map((t, i) => {
        const w = win === 'tie' || win === i;
        return `<div class="score t${i}${w ? ' win' : ''}">${w ? `<span class="badge">${win === 'tie' ? 'Unentschieden' : 'Gewinner'}</span>` : ''}${esc(t.name)} <span class="led" data-sc="${i}">${esc(t.score)}</span></div>`;
      }).join('');
      return top(s) + `<div class="card center"><h1>Endstand</h1><div class="endlist">${rows}</div><p>Danke fürs Mitspielen!</p></div>`;
    },
    question(s) {
      const q = s.question;
      const head = `<div class="qhead"><span class="chip">${esc(q.chip)}</span>${led('')}</div>`.replace('<span class="led"></span>', '<span class="led" data-timer></span>');
      const qbox = `<div class="q" style="font-size:${qSize(q.text, q.image)}vmin">${q.image ? `<img src="${esc(q.image)}" alt="">` : ''}<span>${fmt(q.text)}</span></div>`;
      if (q.type === 'estimate') return top(s) + head + qbox + estimate(q);
      const os = oSize(q.options);
      const opts = q.options.map((o, i) => {
        const cls = ['opt'];
        let stamp = '';
        if (q.pick === i) cls.push('sel', 'c' + i);
        if (q.phase === 'over' && q.pick !== i) cls.push('grey');
        if (q.phase === 'intro' && i >= (q.shown || 0)) cls.push('hide');
        if (q.phase === 'reveal') {
          if (i === q.answer) { cls.push('ring'); stamp = '<span class="stamp">Richtig</span>'; }
          else if (q.pick === i) stamp = '<span class="stamp">Falsch</span>';
          else cls.push('grey');
        }
        return `<button type="button" class="${cls.join(' ')}" data-opt="${i}" style="font-size:${os}vmin"${q.phase === 'open' ? '' : ' disabled'}><span class="l c${i}">${'ABCD'[i]}</span><span>${fmt(o)}</span>${stamp}</button>`;
      }).join('');
      const msg = q.phase === 'intro' ? '' : q.phase === 'open' ? (q.pick == null ? 'Tippe auf deine Antwort.' : 'Deine Stimme ist da. Du kannst noch wechseln.')
        : q.phase === 'over' ? (q.pick == null ? 'Zeit ist um. Diesmal ohne deine Stimme.' : 'Zeit ist um. Gleich kommt die Auflösung.')
          : q.pick === q.answer ? 'Gut gemacht!' : 'Diesmal nicht – weiter geht’s!';
      return top(s) + head + qbox + `<div class="opts${q.phase === 'open' && q.pick != null ? ' picked' : ''}">${opts}</div><p class="status">${msg}</p>`;
    }
  };

  function estimate(q) {
    const done = q.input != null && q.input !== '' && !Tablet.editingEstimate;
    if (q.phase === 'intro') return `<input class="est done" value="" disabled><p class="status"></p>`;
    if (q.phase !== 'open') {
      const v = q.input != null && q.input !== '' ? num(q.input) : '–';
      const msg = q.phase === 'over' ? (q.input ? 'Zeit ist um. Gleich kommt die Auflösung.' : 'Zeit ist um. Diesmal ohne deine Schätzung.')
        : `Lösung: ${num(q.answer)}`;
      return `<input class="est done" value="${esc(v)}" disabled><p class="status">${msg}</p>`;
    }
    if (done) return `<input class="est done" value="${esc(num(q.input))}" disabled><button type="button" class="go light" id="estEdit">Ändern</button><p class="status">✓ Deine Schätzung ist da.</p>`;
    return `<input class="est" id="est" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${esc(Tablet.estBuf ? num(Tablet.estBuf) : '')}" placeholder="?">` +
      `<button type="button" class="go" id="estGo"${Tablet.estBuf ? '' : ' disabled'}>Abgeben</button><p class="status">Tippe deine Schätzung ein.</p>`;
  }

  const Tablet = {
    root: null, cur: null, on: {}, codeBuf: '', login: { name: '', team: null }, estBuf: '', editingEstimate: false, gearOpen: false,

    mount(root) {
      this.root = root;
      root.addEventListener('click', (e) => this.click(e));
      root.addEventListener('input', (e) => this.input(e));
      setInterval(() => this.tick(), 500);
    },

    show(state) {
      const prev = this.cur;
      this.cur = state;
      // Streifen-Übergang wie am Beamer (nur mit „Animationen an“): Seite wechselt, wenn die Streifen alles verdecken
      if (this.wiping) return;
      if (state.anim && prev && wipeTo(prev, state)) {
        this.wiping = true;
        const w = document.createElement('div');
        w.className = 'wipe'; w.innerHTML = '<i></i><i></i><i></i><i></i>';
        document.body.appendChild(w);
        setTimeout(() => { this.wiping = false; this.render(prev, this.cur, true); }, 520);
        setTimeout(() => w.remove(), 1250);
        return;
      }
      this.render(prev, state, false);
    },

    render(prev, state, afterWipe) {
      const q = state.question, pq = prev && prev.question;
      if (!q || !pq || q.text !== pq.text) { this.estBuf = ''; this.editingEstimate = false; }
      if (state.screen !== 'wait') this.gearOpen = false;
      if (state.codeError && !(prev && prev.codeError)) this.codeBuf = this.codeBuf.slice(0, 4);
      // Fokus und Eingabe erhalten, wenn nur der Zustand nachkommt
      const focusId = document.activeElement && document.activeElement.id;
      this.root.innerHTML = band + screens[state.screen](state);
      this.tick();
      if (prev && state.anim) this.animate(prev, state, afterWipe);
      // Gewählte Antwort ploppt auf; kommt die Bestätigung vom Server mitten in die Animation, läuft sie weiter
      if (state.anim && this.justPicked != null && state.question && state.question.pick === this.justPicked) { this.popAt = { i: this.justPicked, t: Date.now() }; this.justPicked = null; }
      if (state.anim && this.popAt && Date.now() - this.popAt.t < 400 && state.question && state.question.pick === this.popAt.i) {
        const o = this.root.querySelector(`[data-opt="${this.popAt.i}"]`);
        if (o) { o.classList.add('a-pop'); o.style.animationDelay = -(Date.now() - this.popAt.t) + 'ms'; }
      }
      if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n); } catch { /* egal */ } } }
      if (state.screen === 'code' && !focusId) { const el = document.getElementById('code'); if (el) el.focus(); }
    },

    redraw() { if (this.cur) this.render(null, this.cur, false); },

    // Optionale Animationen (Spielleitung: Tablets → „Animationen an“). Nur bei echten Wechseln.
    animate(prev, s, afterWipe) {
      const $ = (sel) => this.root.querySelector(sel), $$ = (sel) => [...this.root.querySelectorAll(sel)];
      const q = s.question, pq = prev.question;
      const newScreen = prev.screen !== s.screen || (q && pq && q.id !== pq.id) || ((s.wait || {}).title !== (prev.wait || {}).title);
      if (newScreen && !afterWipe) $$('.card, .qhead, .q').forEach((c) => c.classList.add('a-enter'));
      if (q && pq && q.id === pq.id) {
        if (q.phase === 'intro' && (q.shown || 0) > (pq.shown || 0)) { const o = $(`[data-opt="${q.shown - 1}"]`); if (o) o.classList.add('a-pop'); }
        if (pq.phase === 'intro' && q.phase === 'open') { $$('.opt').forEach((o) => o.classList.add('a-wake')); const t = $('[data-timer]'); if (t) t.classList.add('a-pop'); }
        if (pq.phase === 'open' && q.phase === 'over') $$('.opt.grey').forEach((o) => o.classList.add('a-fade'));
        if (pq.phase !== 'reveal' && q.phase === 'reveal') {
          $$('.opt.grey').forEach((o) => o.classList.add('a-fade'));
          $$('.stamp').forEach((st, k) => { st.classList.add('a-stamp'); st.style.animationDelay = (0.25 + k * 0.15) + 's'; });
          if (q.pick != null && q.pick !== q.answer) { const o = $(`[data-opt="${q.pick}"]`); if (o) o.classList.add('a-shake'); }
          const ring = $('.opt.ring'); if (ring) ring.classList.add('a-pop');
          const st = $('.status'); if (st) st.classList.add('a-enter');
        }
      }
      // Punkte hochzählen
      if (s.screen === 'end' && prev.screen !== 'end') {
        $$('[data-sc]').forEach((n) => count(n, 0, s.teams[+n.dataset.sc].score, 2200));
        $$('.endlist .badge').forEach((b) => { b.classList.add('a-badge'); });
        $$('.endlist .score.win').forEach((r) => r.classList.add('a-win'));
      } else if (prev.teams && s.teams) {
        $$('[data-sc]').forEach((n) => { const i = +n.dataset.sc, a = prev.teams[i].score, b = s.teams[i].score; if (a !== b) count(n, a, b, 1400); });
      }
    },

    click(e) {
      if (e.target.id === 'gearShade') { this.gearOpen = false; this.redraw(); return; }
      const t = e.target.closest('button');
      if (!t || t.disabled) return;
      if (t.dataset.team != null) { this.login.team = Number(t.dataset.team); this.redraw(); return; }
      if (t.id === 'join') { this.on.join && this.on.join(this.login.name.trim(), this.login.team); return; }
      if (t.dataset.opt != null) { this.justPicked = Number(t.dataset.opt); this.on.vote && this.on.vote(this.justPicked); return; }
      if (t.id === 'estGo') { this.editingEstimate = false; this.on.estimate && this.on.estimate(Number(this.estBuf)); return; }
      if (t.id === 'estEdit') { this.editingEstimate = true; this.estBuf = String(this.cur.question.input || ''); this.redraw(); const el = document.getElementById('est'); if (el) el.focus(); return; }
      if (t.id === 'gear') { this.gearOpen = !this.gearOpen; this.redraw(); return; }
      if (t.id === 'gearClose') { this.gearOpen = false; this.redraw(); return; }
      if (t.id === 'edit') { this.gearOpen = false; this.on.edit && this.on.edit(); }
    },

    input(e) {
      const el = e.target;
      if (el.id === 'code') {
        this.codeBuf = el.value.replace(/\D/g, '').slice(0, 4);
        if (this.cur.codeError) this.cur = { ...this.cur, codeError: false };
        this.redraw();
        if (this.codeBuf.length === 4 && this.on.code) this.on.code(this.codeBuf);
      } else if (el.id === 'name') {
        this.login.name = el.value;
        const b = document.getElementById('join');
        if (b) b.disabled = !(this.login.name.trim() && this.login.team != null);
      } else if (el.id === 'est') {
        this.estBuf = el.value.replace(/\D/g, '').slice(0, 12);
        el.value = this.estBuf ? num(this.estBuf) : '';
        const b = document.getElementById('estGo');
        if (b) b.disabled = !this.estBuf;
      }
    },

    tick() {
      const n = this.root && this.root.querySelector('[data-timer]');
      const q = this.cur && this.cur.question;
      if (!n || !q) return;
      const left = q.phase === 'intro' ? Math.round((q.remainingMs || 0) / 1000) : q.phase === 'open' ? Math.max(0, Math.ceil(((q.timerEnds || 0) - Date.now()) / 1000)) : 0;
      n.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    }
  };

  // Streifen beim Wechsel zurück ins Warten (Brett), zum Endstand und von dort in eine neue Frage
  function wipeTo(prev, s) {
    if (prev.screen === s.screen) return false;
    if (s.screen === 'end') return true;
    if (s.screen === 'wait' && ['question', 'vorn'].includes(prev.screen)) return true;
    if (s.screen === 'question' && prev.screen === 'wait') return true;
    return false;
  }

  function count(el, from, to, dur) {
    const t0 = performance.now();
    const step = (now) => {
      if (!el.isConnected) return;
      const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (t < 1) requestAnimationFrame(step);
    };
    el.textContent = from;
    requestAnimationFrame(step);
  }

  window.Tablet = Tablet;
})();
