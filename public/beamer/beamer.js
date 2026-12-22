/* Zahl um Zahl – Beamer-Ansicht.
 *
 * Die Ansicht wird ausschließlich aus einem Zustandsobjekt gezeichnet (Beamer.show(state)).
 * Animationen laufen nur, wenn ein Zustand live auf seinen Vorgänger folgt. Kommt ein Zustand
 * ohne passenden Vorgänger (erste Anzeige, Neuverbindung, Sprung), wird sofort das Endbild gezeigt.
 *
 * Zustand (vorläufig, wird beim Anbinden an die Spiellogik festgezurrt):
 * {
 *   screen: 'lobby' | 'board' | 'question' | 'end',
 *   title, url,
 *   teams: [{ name, score }, { name, score }],          // 0 = Gelb, 1 = Orange
 *   active: 0 | 1,
 *   sound: true | false,                                // Schalter der Spielleitung
 *   players: [{ id, name, team, online }],
 *   categories: [{ name, color }],
 *   cells: [[{ points, played: null | { front: 0|1, frontOk, vote: 0|1|'tie'|null } }]],  // [Kategorie][Zeile]
 *   question: {
 *     cat, row, points, type: 'choice' | 'estimate', text, image,
 *     options, answer,                                  // choice
 *     solution, input, median: [a, b], count: [a, b],       // estimate
 *     phase: 'open' | 'input' | 'locked' | 'front' | 'vote',
 *     pick, frontOk, votesIn: '17/22', timerEnds,
 *     vote: { pct: [a, b], right: [a, b], total: [a, b], winner: 0 | 1 | 'tie' }
 *   }
 * }
 */
(function () {
  'use strict';

  const LIGHT = ['#E9BB66', '#E27546'];
  const TCLS = ['t-g', 't-o'];
  const TCOL = ['#E9BB66', '#E27546'];
  const LOGO = 'beamer/logo.svg';

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (s) => esc(s).replace(/(\d+(?:,\d+)?)\/(\d+(?:,\d+)?)/g, '<span class="frac"><span>$1</span><span>$2</span></span>');
  const num = (n) => Math.round(n).toLocaleString('de-DE');
  /** Schriftgröße, mit der eine Zahl in die Breite passt (Rubik 800: Ziffer .68 em, Punkt .32 em). */
  const fitPx = (txt, base, width) => {
    const em = [...String(txt)].reduce((w, c) => w + (/\d/.test(c) ? .68 : .32), 0);
    return Math.min(base, Math.floor(width / (em || 1)));
  };
  const pts = (n) => String(Math.round(n));   // LED-Punkte ohne Tausenderpunkt
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Bausteine ----------
  const band = '<div class="band" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
  const logo = `<img class="logo" src="${LOGO}" alt="Zahl um Zahl">`;

  function teamChips(s) {
    return '<div class="teams">' + s.teams.map((t, i) =>
      `<div class="team ${TCLS[i]}${s.active === i && s.screen !== 'lobby' ? ' active' : ''}" data-team="${i}">${esc(t.name)}` +
      `<span class="led" data-score="${i}">${pts(t.score)}</span><span class="plus" data-plus="${i}"></span></div>`).join('') + '</div>';
  }

  function head(s, chip) {
    return `<div class="head"><div class="head-l">${logo}${chip ? `<span class="chip">${chip}</span>` : ''}</div>${teamChips(s)}</div>`;
  }

  function catChip(s) {
    const q = s.question;
    return `${esc(s.categories[q.cat].name)} · ${q.points}`;
  }

  function person(color, stroke) {
    return `<svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="4.2" fill="${color}" stroke="${stroke}" stroke-width="2"/><path d="M3.5 22c0-4.8 3.8-8 8.5-8s8.5 3.2 8.5 8z" fill="${color}" stroke="${stroke}" stroke-width="2"/></svg>`;
  }

  let clipId = 0;
  function box(vote) {
    if (vote == null) return '';
    if (vote === 'tie') {
      const id = 'cl' + (++clipId);
      return `<svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true"><defs><clipPath id="${id}"><rect x="2.5" y="2.5" width="19" height="19" rx="5"/></clipPath></defs>` +
        `<g clip-path="url(#${id})"><polygon points="0,0 24,0 0,24" fill="${TCOL[0]}"/><polygon points="24,0 24,24 0,24" fill="${TCOL[1]}"/><line x1="24" y1="0" x2="0" y2="24" stroke="#22282B" stroke-width="2"/></g>` +
        `<rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="none" stroke="#22282B" stroke-width="2.2"/></svg>`;
    }
    return `<svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="${TCOL[vote]}" stroke="#22282B" stroke-width="2.2"/></svg>`;
  }

  function cellHtml(s, c, r) {
    const cell = s.cells[c][r];
    const col = s.categories[c].color;
    if (cell.played) {
      const p = cell.played;
      const fig = p.frontOk ? person(TCOL[p.front], '#22282B') : person('#E3E5E8', '#A3AAB1');
      return `<div class="cell played" data-c="${c}" data-r="${r}">${fig}<span class="sep"></span>${box(p.vote)}</div>`;
    }
    return `<div class="cell${LIGHT.includes(col) ? ' light' : ''}" data-c="${c}" data-r="${r}" style="background:${col}">${cell.points}</div>`;
  }

  function optionHtml(q, i, opts = {}) {
    const cls = ['opt'];
    let stamp = '';
    const ph = q.phase;
    if (ph === 'intro' && i >= (q.shown || 0)) cls.push('hidden');
    if (ph === 'locked' && q.pick === i) cls.push('locked');
    if (ph === 'front' && opts.revealed !== false) {
      if (q.pick === i) cls.push('locked');
      if (i === q.answer && !q.frontOk) cls.push('solution');
      if (i !== q.answer && i !== q.pick) cls.push('dim');
      if (i === q.pick) stamp = `<span class="stamp${q.frontOk ? '' : ' bad'}">${q.frontOk ? 'Richtig' : 'Falsch'}</span>`;
      else if (i === q.answer) stamp = '<span class="stamp">Richtig</span>';
    }
    return `<div class="${cls.join(' ')}" data-opt="${i}"><span class="letter l${i}">${'ABCD'[i]}</span><span>${fmt(q.options[i])}</span>${stamp}</div>`;
  }

  function foot(q) {
    return `<div class="foot"><span class="chip label" style="font-size:20px">Stimmen <b class="votes">${esc((q.votesIn || '0/0').replace('/', ' / '))}</b></span>` +
      `<span class="led timer" data-timer></span></div>`;
  }

  /** Lange Antworten: kleinere Schrift für Antworten und Frage. */
  const longOpts = (q) => (q.options || []).some((o) => String(o).length > 22);

  function qPanel(q, small) {
    if (q.image) return `<div class="panel q-panel img"><img src="${esc(q.image)}" alt=""><p>${fmt(q.text)}</p></div>`;
    const len = String(q.text || '').length;
    const lc = len > 240 ? ' xxlong' : len > 110 ? ' xlong' : len > 60 || longOpts(q) ? ' long' : '';
    return `<div class="panel q-panel${small ? ' small' : ''}${lc}"><p>${fmt(q.text)}</p></div>`;
  }

  // ---------- Seiten ----------
  const screens = {
    lobby(s) {
      const roster = (i) => {
        const ps = s.players.filter((p) => p.team === i);
        return `<div class="roster"><div class="roster-h ${TCLS[i]}">${esc(s.teams[i].name)}<span>${ps.length} ${ps.length === 1 ? 'Person' : 'Personen'}</span></div>` +
          `<div class="names">${ps.map((p) => `<span class="name${p.online === false ? ' off' : ''}" data-player="${esc(p.id)}">${esc(p.name)}</span>`).join('')}</div></div>`;
      };
      return `<div class="head"><div class="head-l">${logo}</div><span class="chip">${esc(s.title || '')}</span></div>` +
        `<div class="lobby-main"><div class="panel join"><img class="big-logo" src="${LOGO}" alt="Zahl um Zahl"><p class="t">Mitspielen</p>` +
        `<p>Im Browser öffnen:</p><p class="url">${esc(s.url || location.host)}</p>` +
        (s.code ? `<p>Spielcode:</p><p class="code">${esc(s.code)}</p>` : '<p>Namen eingeben, Team wählen, fertig.</p>') + `</div>` +
        `<div class="panel rosters">${roster(0)}${roster(1)}</div></div>`;
    },

    board(s) {
      let h = s.categories.map((c) => `<div class="cat" style="border-color:${c.color}">${esc(c.name)}</div>`).join('');
      const rows = Math.max(...s.cells.map((c) => c.length));
      for (let r = 0; r < rows; r++) for (let c = 0; c < s.categories.length; c++) h += cellHtml(s, c, r);
      return head(s) + `<div class="panel board">${h}</div>`;
    },

    question(s) {
      const q = s.question;
      if (q.type === 'estimate') return screens.estimate(s);
      if (q.phase === 'vote' || q.phase === 'voteIntro') return head(s, catChip(s)) + voteSplit(s);
      return head(s, catChip(s)) + qPanel(q) + `<div class="opts${longOpts(q) ? ' long' : ''}">${q.options.map((_, i) => optionHtml(q, i)).join('')}</div>` + foot(q);
    },

    estimate(s) {
      const q = s.question;
      const h = head(s, catChip(s));
      if (q.phase === 'open' || q.phase === 'intro') return h + qPanel(q) + foot(q);
      if (q.phase === 'vote' || q.phase === 'voteIntro') return h + voteSplit(s);
      // Während der Eingabe zählt, was an der Tafel getippt wurde (sonst löscht jedes neue Update die Ziffern)
      const v = q.phase === 'input' ? (Beamer.input || '') : String(q.input || '');
      const shown = v ? num(Number(v)) : '';
      const front = q.phase === 'front';
      const stamp = front ? `<span class="stamp${q.frontOk ? '' : ' bad'}">${q.frontOk ? 'Richtig' : 'Falsch'}</span>` : '';
      const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '⌫', '0', 'OK']
        .map((k) => `<button type="button" class="key${k === 'OK' ? ' ok' : ''}" data-key="${k}">${k}</button>`).join('');
      return h + qPanel(q, true) +
        `<div class="est${front ? ' open' : ''}">` +
        `<div class="panel field${q.phase === 'locked' ? ' locked' : ''}">` +
        `<div class="row"><span class="num" style="font-size:${fitPx(shown, 72, front ? 560 : 356)}px" data-input>${shown}</span>${stamp}</div>` +
        (q.phase === 'locked' ? '<span class="ok">Eingeloggt</span>' : '') +
        (front ? `<div class="row" data-solrow><span class="lbl">Lösung</span><span class="sol" style="font-size:${fitPx(num(q.solution), 72, 560)}px" data-sol>${num(q.solution)}</span></div>` : '') +
        `</div><div class="panel keys">${keys}</div></div>`;
    },

    end(s) {
      const [a, b] = s.teams.map((t) => t.score);
      const win = s.endShown === false ? null : a === b ? 'tie' : a > b ? 0 : 1;
      const card = (i) => `<div class="endcard ${TCLS[i]}${win === 'tie' || win === i ? ' win' : ''}" data-card="${i}">` +
        (win === 'tie' || win === i ? `<span class="badge">${win === 'tie' ? 'Unentschieden' : 'Gewinner'}</span>` : '') +
        `<span class="n">${esc(s.teams[i].name)}</span><span class="led" data-end="${i}">${s.endShown === false ? '?' : pts(s.teams[i].score)}</span></div>`;
      return `<div class="head"><div class="head-l">${logo}</div><span class="chip">Endstand</span></div><div class="end-main">${card(0)}${card(1)}</div>`;
    }
  };

  function voteSplit(s) {
    const q = s.question;
    const v = q.vote || { pct: [0, 0], right: [0, 0], total: [0, 0], winner: null };
    const est = q.type === 'estimate';
    const pend = q.phase === 'voteIntro'; // Seite steht, aufgedeckt wird mit dem nächsten Klick
    const hid = pend ? ' hidden' : '';
    let recap = `<span class="label">${catChip(s)}</span><p${String(q.text).length > 240 ? ' class="long xl"' : String(q.text).length > 160 ? ' class="long"' : ''}>${fmt(q.text)}</p>`;
    if (est) recap += `<div class="ans" style="justify-content:space-between"><span class="label">Lösung</span><span style="font-size:${fitPx(num(q.solution), 36, 190)}px">${num(q.solution)}</span></div>`;
    else recap += `<div class="ans${String(q.options[q.answer]).length > 5 ? ' long' : ''}"><span class="letter l${q.answer}">${'ABCD'[q.answer]}</span><span class="t">${fmt(q.options[q.answer])}</span><span class="stamp">Richtig</span></div>`;
    const award = (i) => (v.winner === i || v.winner === 'tie') ? `<span class="award" data-award="${i}" style="background:${TCOL[i]}">+${q.points}</span>` : '';
    let right;
    if (v.classic) {
      const card = (i) => `<div class="avg${v.winner === i || v.winner === 'tie' ? ' win-' + 'go'[i] : ''}" data-avg="${i}">${award(i)}` +
        `<span class="tag ${TCLS[i]}">${esc(s.teams[i].name)}</span><span class="sub">${pend ? '?' : v.winner === i ? 'gewinnt' : v.winner === 'tie' ? 'gleichauf' : ''}</span></div>`;
      right = `<div class="panel vote"><span class="label">Abstimmung mit Karten</span><div class="avgs">${card(0)}${card(1)}</div></div>`;
    } else if (est) {
      const avg = q.median || [0, 0];
      const px = Math.min(...avg.map((a) => fitPx(a == null ? '–' : num(a), 54, 250)));
      const card = (i) => `<div class="avg${v.winner === i || v.winner === 'tie' ? ' win-' + 'go'[i] : ''}" data-avg="${i}">${award(i)}` +
        `<span class="tag ${TCLS[i]}">${esc(s.teams[i].name)}</span><span class="n" style="font-size:${px}px" data-avgn="${i}">${pend ? '?' : avg[i] == null ? '–' : num(avg[i])}</span>` +
        `<span class="sub">${(q.count || [0, 0])[i]} Schätzungen</span></div>`;
      right = `<div class="panel vote"><span class="label">Abstimmung · Mittlere Schätzung</span><div class="avgs">${card(0)}${card(1)}</div></div>`;
    } else {
      const col = (i) => `<div class="col"><div class="track"><div class="grid" style="bottom:25%"></div><div class="grid" style="bottom:50%"></div><div class="grid" style="bottom:75%"></div>` +
        `<div class="bar" data-bar="${i}" style="background:${TCOL[i]};height:${pend ? 0 : barPx(v.pct[i])}px"></div>${award(i)}</div>` +
        `<span class="pct${hid}" data-pct="${i}">${v.pct[i]} %</span><span class="tag ${TCLS[i]}">${esc(s.teams[i].name)}</span>` +
        `<span class="sub${hid}" data-sub="${i}">${v.right[i]} von ${v.total[i]} richtig</span></div>`;
      right = `<div class="panel vote"><span class="label">Abstimmung · richtig abgestimmt</span><div class="cols">${col(0)}${col(1)}</div></div>`;
    }
    return `<div class="split"><div class="panel recap">${recap}</div>${right}</div>`;
  }

  // Balkenhöhe: Spur 300 px, Rahmen 5 px, Innenabstand 10 px → 270 px nutzbar
  const barPx = (pct) => Math.max(0, Math.min(100, pct)) / 100 * 270;

  // ---------- Klang ----------
  const snd = (name, opts) => { if (window.Sound) Sound.play(name, opts); };
  /** Wechselt Seite, Frage oder Schritt, wird Laufendes ausgeblendet. */
  const stepKey = (s) => [s.screen, s.endShown, s.question && [s.question.cat, s.question.row, s.question.phase]].join();
  /** Gleicher Inhalt? Ohne Restzeit und (außer in der Lobby) ohne Spielerliste, die auf dem Beamer nicht zu sehen ist. */
  const sameView = (a, b) => {
    const key = (s) => JSON.stringify({ ...s, sound: 0, players: s.screen === 'lobby' ? s.players : 0, question: s.question && { ...s.question, remainingMs: s.question.phase === 'intro' ? s.question.remainingMs : 0, timerEnds: 0 } });
    return key(a) === key(b);
  };

  // ---------- Beamer ----------
  const Beamer = {
    stage: null, cur: null, gen: 0, timers: [], input: '',
    onSubmitEstimate: null, onPick: null, onFrontAnswer: null, onOpenInput: null, onLocked: null, control: true,

    mount(stage) {
      this.stage = stage;
      const fit = () => {
        // Bühne füllt das ganze Fenster: Grundmaß 1280×720, die längere Seite wächst mit
        const k = Math.min(innerWidth / 1280, innerHeight / 720);
        stage.style.width = Math.ceil(innerWidth / k) + 'px';
        stage.style.height = Math.ceil(innerHeight / k) + 'px';
        stage.style.transform = `scale(${k})`;
        this.scale = k;
      };
      addEventListener('resize', fit); fit();
      stage.addEventListener('click', (e) => {
        const k = e.target.closest('[data-key]');
        if (k) return this.key(k.dataset.key);
        const s = this.cur, q = s && s.question;
        if (!s) return;
        if (!this.control) {
          const tap = e.target.closest('.cell:not(.played), [data-opt], .q-panel, .field');
          if (tap && this.onLocked) this.onLocked();
          return;
        }
        const cell = e.target.closest('.cell:not(.played)');
        if (cell && s.screen === 'board') return this.onPick && this.onPick(+cell.dataset.c, +cell.dataset.r);
        if (!q || s.screen !== 'question') return;
        const opt = e.target.closest('[data-opt]');
        if (opt && q.type !== 'estimate' && (q.phase === 'open' || q.phase === 'locked')) return this.onFrontAnswer && this.onFrontAnswer(+opt.dataset.opt);
        if (q.type === 'estimate' && (q.phase === 'open' || q.phase === 'locked') && e.target.closest('.q-panel, .field, .foot')) return this.onOpenInput && this.onOpenInput();
      });
      setInterval(() => this.tickTimer(), 250);
    },

    /** Zustand anzeigen. live=false: ohne Animation direkt ins Endbild. */
    show(state, { live = true } = {}) {
      const prev = this.cur;
      this.cur = state;
      // Nichts Sichtbares geändert (z. B. ein Tablet verbindet sich neu): laufende Animation und Ton nicht abbrechen
      if (live && prev && sameView(prev, state)) return this.tickTimer();
      if (!live) this.lastLeft = null;
      if (window.Sound && (!live || (prev && stepKey(prev) !== stepKey(state)))) Sound.stop();
      const g = ++this.gen;
      this.timers.forEach(clearTimeout); this.timers = [];
      this.stage.querySelectorAll('.wipe, .zoom').forEach((n) => n.remove());
      if (state.question && state.question.phase === 'input' && !(prev && prev.question && prev.question.phase === 'input')) this.input = state.question.input || '';
      const kind = live && prev ? transition(prev, state) : 'cut';
      if (kind === 'wipe') return this.wipe(prev, state, g);
      if (kind === 'field') return this.field(prev, state, g);
      this.swap(state);
      if (live && prev) this.animate(prev, state, g);
    },

    later(ms, fn, g) { this.timers.push(setTimeout(() => { if (g === this.gen) fn(); }, ms)); },

    swap(state, cls) {
      const el = document.createElement('div');
      el.className = 'screen' + (cls ? ' ' + cls : '');
      el.innerHTML = band + screens[state.screen](state);
      this.stage.querySelectorAll('.screen').forEach((n) => n.remove());
      this.stage.prepend(el);
      this.screenEl = el;
      this.tickTimer();
      return el;
    },

    wipe(prev, state, g) {
      const w = document.createElement('div');
      w.className = 'wipe'; w.innerHTML = '<i></i><i></i><i></i><i></i>';
      this.stage.appendChild(w);
      snd('streifen');
      this.later(560, () => { this.swap(state); this.animate(prev, state, g, true); }, g);
      this.later(1300, () => w.remove(), g);
    },

    field(prev, state, g) {
      const q = state.question;
      const tile = this.stage.querySelector(`.cell[data-c="${q.cat}"][data-r="${q.row}"]`);
      if (!tile) { this.swap(state); return; }
      tile.classList.add('glow');
      snd('feld');
      const sr = this.stage.getBoundingClientRect(), tr = tile.getBoundingClientRect(), k = this.scale || 1;
      const color = state.categories[q.cat].color;
      this.later(650, () => {
        const z = document.createElement('div');
        z.className = 'zoom';
        Object.assign(z.style, {
          left: (tr.left - sr.left) / k + 'px', top: (tr.top - sr.top) / k + 'px',
          width: tr.width / k + 'px', height: tr.height / k + 'px',
          background: color, color: LIGHT.includes(color) ? '#22282B' : '#fff'
        });
        z.innerHTML = `<span class="zc">${esc(state.categories[q.cat].name)}</span><span class="zp">${q.points}</span>`;
        this.stage.appendChild(z);
        void z.offsetWidth;
        z.classList.add('full');
        this.later(2000, () => {
          const el = this.swap(state, 'below pan-in');
          this.stage.appendChild(z);
          void el.offsetWidth;
          z.classList.add('pan');
          el.classList.remove('below');
          this.later(700, () => { z.remove(); el.classList.remove('pan-in'); }, g);
        }, g);
      }, g);
    },

    animate(prev, s, g, afterWipe) {
      const el = this.screenEl;
      const pq = prev.question || {}, q = s.question || {};
      const same = prev.screen === s.screen && pq.cat === q.cat && pq.row === q.row;

      if (s.screen === 'lobby') {
        const known = new Set((prev.players || []).map((p) => p.id));
        const fresh = s.players.filter((p) => !known.has(p.id));
        fresh.forEach((p) => { const n = el.querySelector(`[data-player="${CSS.escape(p.id)}"]`); if (n) n.classList.add('neu'); });
        if (fresh.length) snd('plopp');
        return;
      }

      if (s.screen === 'end') {
        if (s.endShown && !(prev.screen === 'end' && prev.endShown)) this.animEnd(el, g, afterWipe ? 300 : 0);
        return;
      }
      if (s.screen !== 'question' || !same) return;

      if (pq.phase === 'intro' && q.phase === 'intro' && q.shown > (pq.shown || 0)) {
        const o = el.querySelector(`[data-opt="${q.shown - 1}"]`); if (o) o.classList.add('pop');
        snd('antwort');
        return;
      }
      if (pq.phase === 'voteIntro' && q.phase === 'vote' && q.vote && q.vote.classic) {
        const aw = el.querySelectorAll('[data-award]');
        aw.forEach((a) => a.classList.add('pop'));
        snd('abstimmung', { win: q.vote.winner != null });
        return this.scores(prev, s, el, 500, g);
      }
      if (q.type !== 'estimate') {
        if ((pq.phase === 'open' || pq.phase === 'locked') && q.phase === 'locked' && pq.pick !== q.pick) {
          const o = el.querySelector(`[data-opt="${q.pick}"]`); if (o) o.classList.add('anim');
          snd('einloggen');
        }
        if (pq.phase === 'locked' && q.phase === 'front') {
          el.querySelectorAll('.stamp').forEach((n) => n.classList.add('anim'));
          snd(q.frontOk ? 'richtig' : 'falsch');
          if (!q.frontOk) { const o = el.querySelector(`[data-opt="${q.pick}"]`); if (o) o.classList.add('shake'); }
          this.scores(prev, s, el, 500, g);
        }
        if (pq.phase === 'voteIntro' && q.phase === 'vote') this.animBars(prev, s, el, g);
      } else {
        if (pq.phase === 'input' && q.phase === 'locked') {
          const f = el.querySelector('.field'); if (f) f.animate([{ transform: 'scale(1.03)' }, { transform: 'none' }], 350);
          snd('einloggen');
        }
        if (pq.phase === 'locked' && q.phase === 'front') this.animEstimate(prev, s, el, g);
        if (pq.phase === 'voteIntro' && q.phase === 'vote') this.animAvg(prev, s, el, g);
      }
    },

    /** LED-Punkte von alt auf neu hochzählen, „+X“ unter dem Team aufsteigen lassen. */
    scores(prev, s, el, delay, g) {
      s.teams.forEach((t, i) => {
        const from = prev.teams[i].score, to = t.score;
        if (from === to) return;
        const led = el.querySelector(`[data-score="${i}"]`), plus = el.querySelector(`[data-plus="${i}"]`);
        led.textContent = pts(from);
        this.later(delay, () => {
          plus.textContent = (to > from ? '+' : '−') + Math.abs(to - from);
          plus.classList.add('fly');
          this.later(400, () => count(led, from, to, 1600, () => g === this.gen, easeOut, pts), g);
        }, g);
      });
    },

    animBars(prev, s, el, g) {
      const v = s.question.vote;
      const bars = [0, 1].map((i) => el.querySelector(`[data-bar="${i}"]`));
      const hide = el.querySelectorAll('[data-pct], [data-award], [data-sub]');
      hide.forEach((n) => n.classList.add('hidden'));
      bars.forEach((b) => { b.style.height = '0px'; });
      const path = racePath(v.pct);
      const t0 = performance.now(), DUR = 4000, JUMP = 350;
      snd('abstimmung', { from: 0.15, hit: (DUR + 100) / 1000, win: v.winner != null });
      const step = (now) => {
        if (g !== this.gen) return;
        const t = now - t0;
        bars.forEach((b, i) => {
          let p;
          if (t < DUR) p = sample(path[i], t / DUR);
          else p = sample(path[i], 1) + (v.pct[i] - sample(path[i], 1)) * easeOut(Math.min(1, (t - DUR) / JUMP));
          b.style.height = barPx(p) + 'px';
        });
        if (t < DUR + JUMP) requestAnimationFrame(step);
        else hide.forEach((n) => { n.classList.remove('hidden'); n.classList.add('pop'); });
      };
      requestAnimationFrame(step);
      this.scores(prev, s, el, DUR + JUMP + 300, g);
    },

    animEstimate(prev, s, el, g) {
      const q = s.question;
      const est = el.querySelector('.est'), row = el.querySelector('[data-solrow]'), sol = el.querySelector('[data-sol]');
      const stamp = el.querySelector('.field .stamp');
      est.classList.remove('open');
      row.classList.add('hidden'); if (stamp) stamp.classList.add('hidden');
      sol.textContent = '0';
      void est.offsetWidth;
      this.later(50, () => est.classList.add('open'), g);
      this.later(750, () => {
        row.classList.remove('hidden'); row.classList.add('pop');
        count(sol, 0, q.solution, 2600, () => g === this.gen, easeOutSlow);
      }, g);
      this.later(3500, () => { if (stamp) { stamp.classList.remove('hidden'); stamp.classList.add('anim'); } snd(q.frontOk ? 'richtig' : 'falsch'); }, g);
      this.scores(prev, s, el, 3700, g);
    },

    animAvg(prev, s, el, g) {
      const q = s.question;
      const avg = q.median || [0, 0];
      const cards = el.querySelectorAll('[data-avg]');
      snd('abstimmung', { from: 0.1, hit: 2.4, win: q.vote.winner != null });
      const wins = [...cards].map((c) => [...c.classList].find((x) => x.startsWith('win-')));
      cards.forEach((c, i) => { if (wins[i]) c.classList.remove(wins[i]); });
      const awards = el.querySelectorAll('[data-award]');
      awards.forEach((a) => a.classList.add('hidden'));
      [0, 1].forEach((i) => {
        const n = el.querySelector(`[data-avgn="${i}"]`);
        if (avg[i] == null) return;
        n.textContent = '0';
        count(n, 0, avg[i], 2400, () => g === this.gen, easeCount);
      });
      this.later(2400, () => {
        cards.forEach((c, i) => { if (wins[i]) c.classList.add(wins[i]); });
        awards.forEach((a) => { a.classList.remove('hidden'); a.classList.add('pop'); });
      }, g);
      this.scores(prev, s, el, 2800, g);
    },

    animEnd(el, g, delay) {
      const cards = el.querySelectorAll('[data-card]');
      const state = [...cards].map((c) => ({ win: c.classList.contains('win'), badge: c.querySelector('.badge') }));
      cards.forEach((c, i) => { c.classList.remove('win'); if (state[i].badge) state[i].badge.classList.add('hidden'); });
      this.cur.teams.forEach((t, i) => {
        const led = el.querySelector(`[data-end="${i}"]`);
        led.textContent = '0';
        this.later(delay, () => count(led, 0, t.score, 3000, () => g === this.gen, easeCount, pts), g);
      });
      this.later(delay, () => snd('endstand', { from: 0.1, hit: 3 }), g);
      this.later(delay + 3000, () => cards.forEach((c, i) => {
        if (!state[i].win) return;
        c.classList.add('win');
        state[i].badge.classList.remove('hidden'); state[i].badge.classList.add('pop');
      }), g);
    },

    // ---------- Schätzung eintippen (Touch am Beamer) ----------
    key(k) {
      const q = this.cur && this.cur.question;
      if (!q || q.type !== 'estimate' || q.phase !== 'input') return;
      if (k === '⌫') this.input = this.input.slice(0, -1);
      else if (k === 'OK') { if (this.input && this.onSubmitEstimate) this.onSubmitEstimate(Number(this.input)); return; }
      else if (this.input.length < 12) this.input = (this.input + k).replace(/^0+(?=\d)/, '');
      const n = this.screenEl.querySelector('[data-input]');
      n.textContent = this.input ? num(Number(this.input)) : '';
      n.style.fontSize = fitPx(n.textContent, 72, 356) + 'px';
    },

    /** Ton für die letzten fünf Sekunden und das Ende, nur wenn die Zeit vor unseren Augen heruntergelaufen ist. */
    timerSound(q) {
      if (!q || (q.phase !== 'open' && q.phase !== 'input')) { this.lastLeft = null; return; }
      const left = Math.max(0, Math.ceil(((q.timerEnds || 0) - Date.now()) / 1000)), last = this.lastLeft;
      this.lastLeft = left;
      if (last == null || left >= last) return;
      if (left === 0) snd('zeitum'); else if (left <= 5) snd('tick');
    },

    tickTimer() {
      const n = this.screenEl && this.screenEl.querySelector('[data-timer]');
      const q = this.cur && this.cur.question;
      this.timerSound(q);
      if (!n || !q) return;
      const left = q.phase === 'intro' ? Math.round((q.remainingMs || 0) / 1000) : Math.max(0, Math.ceil(((q.timerEnds || 0) - Date.now()) / 1000));
      n.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      n.classList.toggle('zero', left === 0);
    }
  };

  function transition(prev, s) {
    if (prev.screen === s.screen) {
      const a = prev.question, b = s.question;
      if (s.screen === 'question' && a && b && (a.cat !== b.cat || a.row !== b.row)) return 'cut';
      return 'same';
    }
    if (prev.screen === 'board' && s.screen === 'question') return 'field';
    if (s.screen === 'board' || s.screen === 'end') return 'wipe';
    return 'cut';
  }

  // ---------- Zahlen und Kurven ----------
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeCount = (t) => 1 - Math.pow(1 - t, 1.4);   // zählt sichtbar bis zum Schluss, passend zum Trommelwirbel
  const easeOutSlow = (t) => 1 - Math.pow(1 - t, 4);

  function count(el, from, to, dur, alive, ease = easeOut, show = num) {
    const t0 = performance.now();
    const step = (now) => {
      if (!alive()) return;
      const t = Math.min(1, (now - t0) / dur);
      el.textContent = show(from + (to - from) * ease(t));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Zufälliger, knapper Verlauf: beide Balken steigen gemeinsam, die Führung wechselt. */
  function racePath(final) {
    const top = Math.min(62, Math.max(40, (final[0] + final[1]) / 2 + 5));
    const pts = [[0], [0]];   // ein Startpunkt je Balken, sonst stehen sie anfangs still
    let lead = Math.random() < 0.5 ? 1 : -1;
    const N = 7;
    for (let k = 1; k <= N; k++) {
      const t = k / N;
      const base = top * (1 - Math.pow(1 - t, 1.6)) + (Math.random() - 0.5) * 3;
      if (Math.random() < 0.6) lead = -lead;
      const d = (1.5 + Math.random() * 4) * lead;
      pts[0].push(base + d / 2); pts[1].push(base - d / 2);
    }
    return pts;
  }
  function sample(pts, t) {
    const x = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(x)), f = x - i;
    const sm = f * f * (3 - 2 * f);
    return pts[i] + (pts[i + 1] - pts[i]) * sm;
  }

  window.Beamer = Beamer;
})();
