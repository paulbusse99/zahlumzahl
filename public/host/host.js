/* Spielleitung: Start, Lobby, Spiel (Brett und Frage), Bearbeiten, Endstand.
 * Alles wird aus dem Zustand vom Server gezeichnet; jede Aktion geht an den Server. */
(function () {
  'use strict';
  const PIN_KEY = 'zuzPin';
  const TEAMS = ['Team Gelb', 'Team Orange'];
  const L = 'ABCD';
  const num = (n) => Number(n).toLocaleString('de-DE');
  let S = null, sets = [], undoN = 0, tab = null, tabManual = false, drawer = false, editRow = null, editDraft = {}, selSet = null;

  // PIN auch per Adresse: /host?pin=1234 (wird danach aus der Adresszeile entfernt)
  const urlPin = new URLSearchParams(location.search).get('pin');
  if (urlPin) { localStorage.setItem(PIN_KEY, urlPin.trim()); history.replaceState(null, '', location.pathname); }
  const conn = connect(() => ({ type: 'hello', role: 'host', pin: localStorage.getItem(PIN_KEY) || '' }), (msg) => {
    if (msg.type === 'state') { S = msg.state; sets = msg.sets; undoN = msg.undo; render(); }
    else if (msg.type === 'error') {
      if (msg.fatal) { askPin(localStorage.getItem(PIN_KEY) ? 'PIN falsch. PIN der Spielleitung:' : 'PIN der Spielleitung:', (pin) => { localStorage.setItem(PIN_KEY, pin); location.reload(); }); return; }
      showErr(msg.message);
    }
  });
  const act = (action, data) => conn.send({ type: 'host', action, data });
  function showErr(t) { const e = document.getElementById('err'); e.textContent = t; e.style.display = 'block'; clearTimeout(showErr.h); showErr.h = setTimeout(() => { e.style.display = 'none'; }, 3500); }

  const phaseTab = () => ({ lobby: 'Lobby', board: 'Spiel', question: 'Spiel', end: 'Endstand' }[S.phase]);
  const pl = (id) => S.players.find((p) => p.id === id);

  // ---------- Rahmen ----------
  function render() {
    if (!S) return;
    if (!tabManual || !tab) tab = phaseTab();
    document.getElementById('tabs').innerHTML = ['Start', 'Lobby', 'Spiel', 'Bearbeiten', 'Endstand']
      .map((t) => `<button type="button" data-tab="${t}" class="${t === tab ? 'on' : ''}">${t}</button>`).join('');
    const on = S.players.filter((p) => p.online).length;
    const db = document.getElementById('drawerBtn');
    db.textContent = `Teilnehmer ${on}/${S.players.length} ${drawer ? '▸' : '◂'}`;
    db.classList.toggle('on', drawer);
    document.getElementById('undo').disabled = !undoN;
    document.getElementById('sound').textContent = S.sound ? '🔊 Ton an' : '🔇 Ton aus';
    const focus = document.activeElement && document.activeElement.id;
    // Eingaben (z. B. Schätzung vorn) über ein neues Zeichnen retten
    const keep = {};
    document.querySelectorAll('#main input[id]').forEach((i) => { if (i.value !== i.defaultValue) keep[i.id] = [i.value, i.selectionStart]; });
    document.getElementById('main').innerHTML = views[tab]();
    for (const id in keep) { const el = document.getElementById(id); if (el) { el.value = keep[id][0]; if (id === focus && el.setSelectionRange) try { el.setSelectionRange(keep[id][1], keep[id][1]); } catch (e) {} } }
    const d = document.getElementById('drawer');
    d.hidden = !drawer;
    if (drawer) d.innerHTML = drawerHtml();
    if (focus) { const el = document.getElementById(focus); if (el) el.focus(); }
  }

  const scoreChips = () => S.teams.map((t, i) => `<span class="score${S.active === i ? ' on' : ''}"><span class="sq t${i}"></span>${t.name}<b>${t.score}</b></span>`).join('');

  function playerRow(p, { edit = true, front = false, vote = null } = {}) {
    return `<div class="pl${p.online ? '' : ' off'}"><span class="dot"></span><span class="n">${esc(p.name)}</span>${front ? '<span class="tag">vorn</span>' : ''}${vote || ''}` +
      (edit ? `<button class="ic" type="button" title="Ins andere Team" data-move="${p.id}">⇄</button><button class="ic" type="button" title="Entfernen" data-kick="${p.id}">✕</button>` : '') + '</div>';
  }

  function voteBadge(p) {
    const c = S.current;
    if (!c || S.mode !== 'interactive') return '';
    if (c.front.includes(p.id)) return '';
    const v = c.votes[p.id];
    if (v === undefined) return `<span class="mute">${p.online ? '–' : 'offline'}</span>`;
    if (c.type === 'estimate') return `<span style="font-size:13px">${num(v)}</span>`;
    return `<span class="lt ${v === c.answer ? 'ok' : 'bad'}">${L[v]}</span>`;
  }

  function drawerHtml() {
    const c = S.current;
    return '<div class="row"><span class="osw" style="font-size:20px">Teilnehmer</span><span class="sp"></span><button class="ic btn sm" type="button" data-drawer>✕</button></div>' +
      [0, 1].map((t) => {
        const ps = S.players.filter((p) => p.team === t);
        const st = c && c.stats[t];
        return `<div style="display:flex;flex-direction:column;gap:3px"><div class="row" style="gap:8px"><span class="sq t${t}"></span><span class="osw">${TEAMS[t]}</span><span class="sp"></span>` +
          `<span class="mute">${st && S.mode === 'interactive' ? `${st.voted}/${st.total} abgestimmt` : `${ps.filter((p) => p.online).length} online`}</span></div>` +
          ps.map((p) => playerRow(p, { front: c ? c.front.includes(p.id) : S.nextFront.includes(p.id) && S.phase === 'board', vote: voteBadge(p) })).join('') + '</div>';
      }).join('');
  }

  // ---------- Seiten ----------
  const views = {
    Start() {
      const opts = sets.map((x) => `<option value="${esc(x.name)}"${x.name === S.setName ? ' selected' : ''}>${esc(x.title)}</option>`).join('');
      const mode = (m, t, d) => `<button type="button" class="mode${S.mode === m ? ' on' : ''}" data-mode="${m}"><span class="rd"></span><span><b>${t}</b><span class="mute">${d}</span></span></button>`;
      return `<div class="startgrid">` +
        `<div class="card"><h3>Spielcode</h3><span class="code">${S.code}</span><button class="btn" type="button" data-a="newCode">Neuen Code würfeln</button><span class="mute">Steht in der Lobby auf dem Beamer.</span></div>` +
        `<div class="card"><h3>Fragenset</h3><select id="setSel">${opts}</select><button class="btn" type="button" id="loadSet">Laden</button><span class="mute">Aktuell: ${esc(S.title)} · ${S.categories.length} Themen. Laden setzt Punkte und Brett zurück, die Spieler bleiben.</span></div>` +
        `<div class="card"><h3>Modus</h3>${mode('interactive', 'Interaktiv', 'Abstimmen auf den Tablets.')}${mode('classic', 'Klassisch', 'Abstimmen mit Karten, Steuerung nur an der Tafel.')}<span class="mute">Auch mitten im Spiel umstellbar.</span></div>` +
        `<div class="card"><h3>Tablets</h3><div class="row"><span>Animationen</span><span class="seg" data-small><button type="button" data-tanim="1" class="${S.tabletAnim ? 'on' : ''}">an</button><button type="button" data-tanim="0" class="${S.tabletAnim ? '' : 'on'}">aus</button></span></div><span class="mute">Streifen-Übergänge, aufploppende Antworten, Stempel und hochzählende Punkte wie am Beamer. Standard aus (schont alte Tablets). Wirkt sofort.</span></div>` +
        `<div class="card"><h3>Schätzfragen</h3>${tolHtml()}<span class="mute">Ab wann die Schätzung von vorn als richtig gilt. Standard ±10 %, auch mitten im Spiel änderbar. Gespielte Runden bleiben (ändern unter „Bearbeiten“).</span></div></div>` +
        `<div class="row" style="margin-top:auto"><span class="mute">Ein laufendes Spiel bleibt gespeichert, bis du ein neues startest.</span><span class="sp"></span>` +
        (S.phase === 'lobby' ? `<button class="btn pri" type="button" data-tab="Lobby">Zur Lobby ▶</button>` : `<button class="btn pri" type="button" data-tab="${phaseTab()}">Laufendes Spiel fortsetzen ▶</button>`) + '</div>';
    },

    Lobby() {
      const on = S.players.filter((p) => p.online).length;
      const col = (t) => {
        const ps = S.players.filter((p) => p.team === t);
        return `<div class="card"><div class="row" style="gap:10px"><span class="sq t${t}"></span><span class="osw" style="font-size:20px">${TEAMS[t]}</span><span class="mute">${ps.filter((p) => p.online).length} online · ${ps.length}</span></div>` +
          `<div class="plist">${ps.map((p) => playerRow(p)).join('') || '<span class="mute">Noch niemand</span>'}</div></div>`;
      };
      return `<div class="row"><h2>Lobby</h2><span class="mute" style="font-size:16px">Spielcode <b style="color:var(--ink)">${S.code}</b> · ${S.players.length} angemeldet · ${on} online</span><span class="sp"></span>` +
        `<button class="btn" type="button" data-a="balance">Teams ausgleichen</button>` +
        `<button class="btn" type="button" data-kickall${S.players.length ? '' : ' disabled'}>Alle entfernen …</button>` +
        (S.phase === 'lobby' ? `<button class="btn pri" type="button" data-a="start">Spiel starten ▶</button>` : '') + '</div>' +
        `<div class="cols">${col(0)}${col(1)}</div><span class="mute">⇄ schiebt ins andere Team, ✕ entfernt den Namen. Grau = Tablet gerade nicht verbunden.</span>`;
    },

    Spiel() {
      if (S.phase === 'lobby') return '<div class="card"><h3>Noch in der Lobby</h3><div class="row"><button class="btn pri" type="button" data-a="start">Spiel starten ▶</button></div></div>';
      if (S.phase === 'end') return `<div class="card"><h3>${S.endShown ? 'Endstand wird gezeigt' : 'Endstand steht bereit (noch verdeckt)'}</h3><div class="row">${S.endShown ? '' : '<button class="btn pri big" type="button" data-a="showEnd">Weiter: Endstand aufdecken ▶</button>'}<button class="btn" type="button" data-a="resume">Zurück zum Spiel</button></div></div>`;
      return S.current ? questionView() : boardView();
    },

    Bearbeiten() { return editView(); },
    Endstand() { return endView(); }
  };

  function tolHtml() {
    const v = S.tolerancePct;
    const opts = [5, 10, 15, 20, 25];
    return `<div class="row"><span>Vorn richtig bei ±</span><span class="seg">${opts.map((n) => `<button type="button" data-tol="${n}" class="${v === n ? 'on' : ''}">${n}&nbsp;%</button>`).join('')}` +
      `<button type="button" data-tol="?" title="Anderer Wert" class="${opts.includes(v) ? '' : 'on'}">${opts.includes(v) ? '…' : v + '&nbsp;%'}</button></span></div>`;
  }

  function boardView() {
    const cats = S.categories.map((c) => `<div class="cat">${esc(c)}</div>`).join('');
    let cells = '';
    const rows = Math.max(...S.cells.map((c) => c.length));
    for (let r = 0; r < rows; r++) S.cells.forEach((col, ci) => {
      const x = col[r];
      cells += x ? `<button type="button" class="cell${x.played ? ' used' : ''}" data-pick="${ci}:${r}"${x.played ? ' disabled' : ''}>${x.points}</button>` : '<div></div>';
    });
    const team = S.players.filter((p) => p.team === S.active);
    const chk = team.map((p) => `<button type="button" class="chk t${S.active}${S.nextFront.includes(p.id) ? ' on' : ''}${p.online ? '' : ' off'}" data-front="${p.id}"><span class="bx">${S.nextFront.includes(p.id) ? '✓' : ''}</span>${esc(p.name)}</button>`).join('');
    const names = S.nextFront.map((id) => pl(id) && pl(id).name).filter(Boolean).join(', ') || '–';
    return `<div class="row"><h2>${TEAMS[S.active]} ist dran</h2><span class="mute" style="font-size:15px">${S.openFields} Felder offen</span><span class="sp"></span>${scoreChips()}</div>` +
      `<div class="cols"><div class="card" style="flex:1.7"><div class="board" style="grid-template-columns:repeat(${S.categories.length},minmax(0,1fr))">${cats}${cells}</div></div>` +
      `<div class="card"><h3>Wer geht nach vorn?</h3><div class="row" style="gap:6px">${chk || '<span class="mute">Niemand im Team</span>'}</div>` +
      `<div class="row"><span class="mute">Personen vorn:</span><span class="seg"><button type="button" data-fc="1" class="${S.frontCount === 1 ? 'on' : ''}">1</button><button type="button" data-fc="2" class="${S.frontCount === 2 ? 'on' : ''}">2</button></span></div>` +
      `<span class="mute">${S.frontConfirmed ? 'Bestätigt. Die Tablets zeigen „Du bist vorn dran“.' : 'Vorschlag: am längsten nicht vorn. Antippen ändert und bestätigt.'}</span>` +
      (S.frontConfirmed ? '' : `<button class="btn" type="button" data-confirm>Vorschlag bestätigen</button>`) + '</div></div>' +
      `<div class="row"><span>Vorn: <b>${esc(names)}</b> · <span class="mute">Warte auf Feldwahl an der Tafel …</span></span><span class="mute">(Notfalls Feld hier antippen)</span><span class="sp"></span>` +
      `<button class="btn" type="button" data-active="${1 - S.active}">${TEAMS[1 - S.active]} ist dran</button></div>`;
  }

  function questionView() {
    const c = S.current;
    const est = c.type === 'estimate';
    const fa = c.frontAnswer;
    let q = `<div class="qtext">${esc(c.text)}</div>`;
    if (c.image) q += `<img src="${esc(c.image)}" alt="" style="max-height:160px;align-self:flex-start">`;
    if (est) q += tolHtml() + `<div class="row" style="font-size:19px"><span>Lösung: <b>${num(c.answer)}</b></span><span>Vorn: <b>${fa != null ? num(fa) : '–'}</b></span>` +
      `<input id="estIn" inputmode="numeric" placeholder="Schätzung vorn" style="font:inherit;border:2px solid var(--ink);border-radius:10px;padding:8px 10px;width:180px"><button class="btn sm" type="button" data-est>Eintragen</button></div>`;
    else q += `<div class="qopts">${c.options.map((o, i) => `<button type="button" class="qopt${i === c.answer ? ' sol' : ''}${i === fa ? ' front' : ''}" data-fa="${i}"><b>${L[i]}</b>${esc(o)}${i === c.answer ? '<small>✓ Lösung</small>' : ''}</button>`).join('')}</div>` +
      `<span class="mute">Orange umrandet = Antwort von vorn. Kommt von der Tafel, lässt sich hier notfalls antippen.</span>`;

    let stand = '';
    if (S.mode === 'interactive') {
      stand = '<h3>Abgestimmt</h3>' + [0, 1].map((t) => {
        const st = c.stats[t];
        const ps = S.players.filter((p) => p.team === t);
        const bar = `<div class="bar"><b style="width:120px">${TEAMS[t]}</b><div class="tr"><i style="width:${st.total ? st.voted / st.total * 100 : 0}%;background:var(--${'go'[t]})"></i></div><b>${st.voted}/${st.total}</b></div>`;
        return bar + `<div class="who">${ps.map((p) => `<div style="${p.online ? '' : 'opacity:.5'}"><span>${esc(p.name)}</span>${c.front.includes(p.id) ? '<span class="mute">vorn</span>' : voteBadge(p)}</div>`).join('')}</div>`;
      }).join('') + `<span class="mute">Nur hier sichtbar. Offline zählen nicht mit, wer vorn ist, stimmt nicht ab.</span>`;
    } else {
      stand = `<h3>Abstimmung mit Karten</h3><div class="row"><span>Gewonnen hat:</span><span class="seg">${[[0, 'Gelb'], [1, 'Orange'], ['tie', 'Gleich']].map(([v, t]) => `<button type="button" data-cw="${v}" class="${c.classicWinner === v ? 'on' : ''}">${t}</button>`).join('')}</span></div>`;
    }

    const n = est ? 0 : c.options.length;
    const STEPS = [['Frage zeigen' + (n ? ` (Antworten ${Math.min(c.shown || 0, n)}/${n})` : '')], ['Timer läuft'], ['Antwort vorn' + (fa != null ? `: ${est ? num(fa) : L[fa]}` : ' (an der Tafel)')], ['Auflösen vorn'], ['Teamwertung zeigen'], ['Teamwertung aufdecken'], ['Zurück zum Brett']];
    const stage = { intro: 0, open: c.timerRunning ? 1 : 2, input: 2, locked: 3, front: 4, voteIntro: 5, vote: 6 }[c.step];
    const stepsHtml = STEPS.map(([t], i) => `<div class="${i < stage ? 'done' : i === stage ? 'now' : ''}"><span class="c">${i < stage ? '✓' : ''}</span>${t}</div>`).join('');
    const introNext = (c.shown || 0) < n ? `Weiter: Antwort ${L[c.shown || 0]} einblenden ▶` : 'Weiter: Timer starten ▶';
    const next = { intro: introNext, open: 'Erst Antwort von vorn einloggen', input: 'Erst Antwort von vorn einloggen', locked: 'Weiter: Auflösen vorn ▶', front: 'Weiter: Teamwertung zeigen ▶', voteIntro: 'Weiter: Teamwertung aufdecken ▶', vote: 'Weiter: Zurück zum Brett ▶' }[c.step];
    const canNext = !['open', 'input'].includes(c.step);

    return `<div class="row"><h2>${esc(c.category)} · ${c.points}</h2><span class="mute" style="font-size:15px">vorn: ${esc(c.front.map((id) => pl(id) && pl(id).name).filter(Boolean).join(', ') || '–')} (${TEAMS[S.active]})</span><span class="sp"></span>${scoreChips()}</div>` +
      `<div class="cols"><div class="card" style="flex:1.4"><h3>Frage (nur hier mit Lösung)</h3>${q}${stand}</div>` +
      `<div style="display:flex;flex-direction:column;gap:18px">` +
      `<div class="card"><h3>Timer</h3><div class="row"><span class="timer" data-timer>0:00</span><span style="display:flex;flex-direction:column;gap:8px"><button class="btn" type="button" data-a="addTime">+15 s</button><button class="btn" type="button" data-a="stopTimer"${c.timerRunning ? '' : ' disabled'}>Zeit stoppen</button></span></div></div>` +
      `<div class="card"><h3>Ablauf</h3><div class="steps">${stepsHtml}</div>` +
      `<button class="btn pri big" type="button" data-a="advance"${canNext ? '' : ' disabled'}>${next}</button>` +
      `<button class="btn sm" type="button" data-a="cancel" style="align-self:flex-start">✕ Falsches Feld: zurück zum Brett</button></div></div></div>`;
  }

  function editView() {
    const rows = S.rounds.map((r, i) => {
      const ed = editRow === i;
      const fa = ed && editDraft.frontAnswer !== undefined ? editDraft.frontAnswer : r.frontAnswer;
      const w = ed && editDraft.winner !== undefined ? editDraft.winner : r.winner;
      const ok = r.type === 'estimate' ? fa != null && Math.abs(fa - r.solution) <= Math.abs(r.solution) * S.tolerancePct / 100 : fa === r.solution;
      const faCell = ed ? (r.type === 'estimate' ? `<input id="edEst" inputmode="numeric" value="${fa ?? ''}" style="width:110px;font:inherit;border:2px solid var(--ink);border-radius:8px;padding:3px 6px">`
        : `<span class="seg">${r.options.map((_, k) => `<button type="button" data-efa="${k}" class="${fa === k ? 'on' : ''}">${L[k]}</button>`).join('')}</span>`)
        : `<b>${fa == null ? '–' : r.type === 'estimate' ? num(fa) : L[fa]}</b>`;
      const wl = { 0: 'Gelb', 1: 'Orange', tie: 'Gleich' };
      const wCell = ed ? `<span class="seg">${[[0, 'Gelb'], [1, 'Orange'], ['tie', 'Gleich'], ['none', 'Keiner']].map(([v, t]) => `<button type="button" data-ew="${v}" class="${(w ?? 'none') === v ? 'on' : ''}">${t}</button>`).join('')}</span>` : (wl[w] || '–');
      return `<tr class="${ed ? 'ed' : ''}"><td><b>${i + 1}</b></td><td><b>${esc(r.category)} · ${r.points}</b></td><td>${TEAMS[r.team].replace('Team ', '')}</td><td>${esc(r.frontNames.join(', ') || '–')}</td>` +
        `<td>${faCell} <span class="mute">(${r.type === 'estimate' ? num(r.solution) : L[r.solution]})</span></td><td class="${ok ? 'okt' : 'badt'}">${ok ? 'richtig' : 'falsch'}</td><td>${wCell}</td>` +
        `<td>${ed ? `<button class="btn sm pri" type="button" data-esave>Übernehmen</button> <button class="btn sm" type="button" data-ecancel>Abbrechen</button> <button class="btn sm" type="button" data-edel="${i}" title="Runde löschen, Feld wird wieder frei">Feld freigeben</button>` : `<button class="btn sm" type="button" data-edit="${i}">✎</button>`}</td></tr>`;
    }).join('');
    const adj = [0, 1].map((t) => `<div class="row" style="gap:10px"><span class="sq t${t}"></span><b style="flex:1">${TEAMS[t]}</b><b style="font-size:20px">${S.teams[t].score}</b></div>` +
      `<div class="row" style="gap:6px"><button class="btn sm" type="button" data-adj="${t}:-100">−100</button><button class="btn sm" type="button" data-adj="${t}:100">+100</button><button class="btn sm" type="button" data-set="${t}">Wert setzen</button></div>`).join('');
    return `<div class="row"><h2>Bearbeiten</h2><span class="mute" style="font-size:15px">Fehler korrigieren. Punkte und Brett rechnen sich neu und gehen sofort an Beamer und Tablets.</span><span class="sp"></span><button class="btn pri" type="button" data-tab="${phaseTab()}">Zurück zum Spiel</button></div>` +
      `<div class="cols"><div class="card" style="flex:2.6"><h3>Gespielte Runden</h3>` +
      (S.rounds.length ? `<table class="rounds"><tr><th>#</th><th>Feld</th><th>Dran</th><th>Vorn</th><th>Antwort vorn (Lösung)</th><th>Vorn</th><th>Abstimmung gewonnen</th><th></th></tr>${rows}</table>` : '<span class="mute">Noch keine Runde gespielt.</span>') +
      `</div><div class="card"><h3>Punkte von Hand</h3>${adj}<span class="mute">Für Sonderfälle. Lässt sich rückgängig machen.</span></div></div>` +
      `<span class="mute">Die Stimmen von den Tablets lassen sich nicht ändern, nur wer die Abstimmung gewonnen hat.</span>`;
  }

  function endView() {
    const r = S.teams.map((t) => t.rounds);
    const warn = r[0] !== r[1] ? `<div class="note">${TEAMS[r[0] < r[1] ? 0 : 1]} hatte ${Math.abs(r[0] - r[1]) === 1 ? 'eine Runde' : Math.abs(r[0] - r[1]) + ' Runden'} weniger. Noch eine letzte Runde?</div>` : '';
    const sc = S.teams.map((t, i) => `<div class="endsc t${i}"><b class="osw" style="font-size:22px">${TEAMS[i]}</b><b>${t.score}</b><span style="font-size:14px">${t.rounds} ${t.rounds === 1 ? "Runde" : "Runden"} gespielt</span></div>`).join('');
    const ended = S.phase === 'end';
    return `<div class="row"><h2>Spiel beenden</h2><span class="mute" style="font-size:15px">Geht jederzeit, auch wenn noch Felder offen sind.</span></div>` +
      `<div class="cols"><div class="card" style="flex:1.4"><h3>Aktueller Stand</h3><div class="row" style="align-items:stretch">${sc}</div>${warn}<span class="mute">Noch ${S.openFields} Felder offen.</span></div>` +
      `<div class="card"><h3>Aktionen</h3>` +
      (ended ? (S.endShown ? '<div class="note" style="border-color:var(--ink);background:#F6F8F9">Der Endstand wird gerade gezeigt.</div>' : '<button class="btn pri big" type="button" data-a="showEnd">Weiter: Endstand aufdecken ▶</button><span class="mute">Der Beamer zeigt die Seite schon, Punkte und Gewinner kommen mit diesem Klick.</span>') : `<button class="btn pri big" type="button" data-a="end">Endstand auf dem Beamer zeigen ▶</button><span class="mute">Beamer und Tablets wechseln zum Endstand. Aufgedeckt wird mit dem nächsten Klick.</span>`) +
      `<button class="btn" type="button" data-a="resume"${ended ? '' : ' disabled'}>Zurück zum Spiel</button><span class="mute">Auch nach dem Endstand möglich, falls doch weitergespielt wird.</span>` +
      `<div style="height:2px;background:var(--line)"></div><button class="btn" type="button" data-newgame>Neues Spiel starten …</button><span class="mute">Fragt noch einmal nach. Punkte und Brett werden zurückgesetzt, neuer Spielcode. Die Spieler bleiben angemeldet.</span>` +
      `<button class="btn" type="button" data-kickall${S.players.length ? '' : ' disabled'}>Alle Spieler entfernen …</button><span class="mute">Wenn keine Runde mehr folgt: Alle Tablets fliegen raus, es gibt einen neuen Spielcode. Der Punktestand bleibt.</span></div></div>`;
  }

  // ---------- Bedienung ----------
  // Leertaste oder Pfeil rechts = großer Weiter-Knopf (wie ein Presenter)
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    if (e.key !== ' ' && e.key !== 'ArrowRight' && e.key !== 'PageDown') return;
    const b = document.querySelector('#main [data-a="advance"]:not([disabled]), #main [data-a="showEnd"]');
    if (b) { e.preventDefault(); b.click(); }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (b.id === 'undo') return act('undo');
    if (b.id === 'sound') return S && act('sound', { on: !S.sound });
    if (b.id === 'drawerBtn' || d.drawer !== undefined) { drawer = !drawer; return render(); }
    if (d.tab) { tab = d.tab; tabManual = d.tab !== phaseTab(); editRow = null; return render(); }
    if (d.a) { if (d.a === 'addTime') return act('addTime', { sec: 15 }); return act(d.a); }
    if (b.id === 'loadSet') { const n = document.getElementById('setSel').value; if (confirm(`„${n}“ laden? Punkte und Brett werden zurückgesetzt.`)) act('loadSet', { name: n }); return; }
    if (d.mode) return act('mode', { mode: d.mode });
    if (d.move) return act('moveTeam', { playerId: d.move });
    if (d.kick) { const p = pl(d.kick); if (p && confirm(`${p.name} entfernen?`)) act('kick', { playerId: d.kick }); return; }
    if (d.pick) { const [cat, q] = d.pick.split(':').map(Number); return act('pick', { cat, q }); }
    if (d.front) {
      const ids = S.nextFront.includes(d.front) ? S.nextFront.filter((x) => x !== d.front) : [...S.nextFront, d.front].slice(-S.frontCount);
      return act('setFront', { ids });
    }
    if (d.confirm !== undefined) return act('setFront', { ids: S.nextFront });
    if (d.fc) return act('frontCount', { n: Number(d.fc) });
    if (d.active) return act('setActive', { team: Number(d.active) });
    if (d.fa) return act('frontAnswer', { answer: Number(d.fa) });
    if (d.est !== undefined) { const v = document.getElementById('estIn').value.replace(/\D/g, ''); if (v) act('frontAnswer', { answer: Number(v) }); return; }
    if (d.tanim) return act('tabletAnim', { on: d.tanim === '1' });
    if (d.tol) {
      let pct = d.tol;
      if (pct === '?') { const v = prompt('Schätzung von vorn gilt als richtig bei ± … % (0–100):', S.tolerancePct); if (v == null || v.trim() === '') return; pct = v.replace(',', '.'); }
      return act('tolerance', { pct: Number(pct) });
    }
    if (d.cw) return act('classicWinner', { winner: d.cw === 'tie' ? 'tie' : Number(d.cw) });
    if (d.edit) { editRow = Number(d.edit); editDraft = {}; return render(); }
    if (d.ecancel !== undefined) { editRow = null; return render(); }
    if (d.efa) { editDraft.frontAnswer = Number(d.efa); return render(); }
    if (d.ew) { editDraft.winner = d.ew === 'tie' ? 'tie' : d.ew === 'none' ? null : Number(d.ew); return render(); }
    if (d.esave !== undefined) {
      const r = S.rounds[editRow];
      if (r.type === 'estimate') { const v = document.getElementById('edEst').value.replace(/\D/g, ''); if (v) editDraft.frontAnswer = Number(v); }
      act('editRound', { i: editRow, ...editDraft }); editRow = null; return;
    }
    if (d.edel) { if (confirm('Runde löschen? Das Feld wird wieder frei, die Punkte fallen weg.')) { act('deleteRound', { i: Number(d.edel) }); editRow = null; } return; }
    if (d.adj) { const [t, v] = d.adj.split(':').map(Number); return act('adjust', { team: t, delta: v }); }
    if (d.set) { const v = prompt(`Neuer Punktestand für ${TEAMS[d.set]}:`, S.teams[d.set].score); if (v != null && v.trim() !== '') act('setScore', { team: Number(d.set), value: Number(v) }); return; }
    if (d.kickall !== undefined) { if (confirm(`Alle ${S.players.length} Spieler entfernen? Die Tablets landen wieder beim Spielcode, es gibt einen neuen Code.`)) act('kickAll'); return; }
    if (d.newgame !== undefined) { if (confirm('Neues Spiel starten? Punkte und Brett werden zurückgesetzt, es gibt einen neuen Spielcode.')) { act('newGame'); tab = 'Lobby'; tabManual = false; } }
  });

  // Timer lokal herunterzählen (Restzeit kommt vom Server)
  let tEnd = 0, tId = null;
  setInterval(() => {
    const c = S && S.current;
    const n = document.querySelector('[data-timer]');
    if (!c || !n) return;
    const key = c.id + ':' + c.step + ':' + c.timerRunning + ':' + c.remainingMs;
    if (tId !== key) { tId = key; tEnd = Date.now() + c.remainingMs; }
    const left = c.step === 'intro' ? Math.round(c.remainingMs / 1000) : c.timerRunning ? Math.max(0, Math.ceil((tEnd - Date.now()) / 1000)) : 0;
    n.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }, 250);
})();
