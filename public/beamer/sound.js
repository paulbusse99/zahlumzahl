/* Klänge für Zahl um Zahl. Alles wird im Browser erzeugt (Web Audio), keine Audiodateien.
 * Jeder Klang ist eine Funktion (k, t): k = Bausteine, t = Startzeit in Sekunden. */
(function () {
  'use strict';

  /** Bausteine für einen AudioContext, Ausgabe nach `out`. */
  function kit(ctx, out) {
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    const env = (t, dur, vol, attack) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      return g;
    };
    const k = {
      tone(f, t, dur, { type = 'sine', vol = 0.2, attack = 0.008, to = 0, detune = 0 } = {}) {
        const o = ctx.createOscillator(), g = env(t, dur, vol, attack);
        o.type = type; o.detune.value = detune;
        o.frequency.setValueAtTime(f, t);
        if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.8);
        o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
      },
      noise(t, dur, { f = 2000, to = 0, q = 1, type = 'bandpass', vol = 0.2, attack = 0.004 } = {}) {
        const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = env(t, dur, vol, attack);
        s.buffer = buf; s.loop = true; b.type = type; b.Q.value = q;
        b.frequency.setValueAtTime(f, t);
        if (to) b.frequency.exponentialRampToValueAtTime(to, t + dur);
        s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.02);
      },
      /** Glöckchen: Grundton plus schnell verklingende Obertöne */
      bell(f, t, vol = 0.16, dur = 1.2) {
        [[1, 1, 1], [2.76, 0.35, 0.5], [5.4, 0.15, 0.25]].forEach(([r, v, l]) => k.tone(f * r, t, dur * l, { vol: vol * v, attack: 0.003 }));
      },
      /** Bläser: zwei leicht verstimmte Sägezähne, Filter öffnet sich beim Anstoß */
      brass(f, t, dur, vol = 0.1) {
        const lp = ctx.createBiquadFilter(), g = ctx.createGain();
        lp.type = 'lowpass'; lp.Q.value = 1;
        lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(2600, t + 0.06); lp.frequency.linearRampToValueAtTime(1300, t + dur);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.025);
        g.gain.setValueAtTime(vol, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur);
        [-7, 7].forEach((c) => {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = c;
          o.connect(lp); o.start(t); o.stop(t + dur + 0.02);
        });
        lp.connect(g).connect(out);
      },
      kick(t, vol = 0.5) { k.tone(150, t, 0.35, { to: 48, vol }); },
      cymbal(t, dur = 1.2, vol = 0.12) { k.noise(t, dur, { f: 6000, type: 'highpass', q: 0.5, vol }); },
      /** Trommelwirbel, wird bis zum Ende lauter */
      roll(t, dur, vol = 0.2) {
        for (let x = 0, i = 0; x < dur; x += 0.047, i++) {
          const v = vol * (0.25 + 0.75 * (x / dur)) * (i % 2 ? 0.8 : 1);
          k.noise(t + x, 0.085, { f: 1700, q: 0.6, vol: v });
          k.tone(185, t + x, 0.06, { vol: v * 0.4 });
        }
      }
    };
    return k;
  }

  const C5 = 523.25, D5 = 587.33, E5 = 659.25, F5 = 698.46, G5 = 783.99, A5 = 880, C6 = 1046.5, E6 = 1318.5, G6 = 1568, C7 = 2093;

  /* Zwei Fassungen: show = Retro-Spielshow (Bläser, Trommel), glocken = Glockenspiel. */
  const SOUNDS = {
    // Name erscheint in der Lobby
    plopp: {
      show: (k, t) => k.tone(620, t, 0.16, { to: 180, vol: 0.25 }),
      glocken: (k, t) => k.bell(G6, t, 0.13, 0.7)
    },
    // Feld leuchtet auf (0,65 s), dann öffnet sich die Frage
    feld: {
      show: (k, t) => {
        [C5, E5, G5].forEach((f, i) => k.brass(f / 2, t + i * 0.11, 0.13, 0.1));
        k.noise(t + 0.3, 0.4, { f: 500, to: 5000, vol: 0.12, attack: 0.3 });
        [C5 / 2, E5 / 2, G5 / 2, C5].forEach((f) => k.brass(f, t + 0.65, 0.75, 0.08));
        k.kick(t + 0.65, 0.35); k.cymbal(t + 0.65, 0.9, 0.07);
      },
      glocken: (k, t) => {
        [C5, E5, G5, C6, E6].forEach((f, i) => k.bell(f, t + i * 0.11, 0.12, 0.9));
        [C5, G5, C6, G6].forEach((f) => k.bell(f, t + 0.65, 0.1, 1.8));
      }
    },
    // Antwort A bis D erscheint
    antwort: {
      show: (k, t) => { k.tone(420, t, 0.09, { to: 640, vol: 0.16, type: 'triangle' }); k.noise(t, 0.03, { f: 3000, vol: 0.06 }); },
      glocken: (k, t) => k.bell(C6, t, 0.09, 0.45)
    },
    // Letzte fünf Sekunden, je Sekunde einmal
    tick: {
      show: (k, t) => { k.tone(1050, t, 0.05, { type: 'triangle', vol: 0.2, attack: 0.002 }); k.noise(t, 0.025, { f: 2600, q: 3, vol: 0.2, attack: 0.002 }); },
      glocken: (k, t) => { [0, 0.09].forEach((x) => k.noise(t + x, 0.07, { f: 7500, q: 4, vol: 0.22 - x, attack: 0.002 })); k.bell(C7, t, 0.04, 0.15); }
    },
    // Timer steht auf 0
    zeitum: {
      show: (k, t) => { [196, 247, 294].forEach((f) => { k.brass(f, t, 0.28, 0.09); k.brass(f, t + 0.34, 0.8, 0.09); }); },
      glocken: (k, t) => { [0, 0.55].forEach((x) => { k.bell(G5 / 2, t + x, 0.2, 1.8); k.bell(C5 / 2, t + x + 0.02, 0.14, 1.8); }); }
    },
    // Antwort von vorn eingeloggt: kurz und neutral, verrät nichts über richtig/falsch
    einloggen: {
      // Riegel rastet ein: Klick, dann tieferes Klack
      riegel: (k, t) => {
        k.noise(t, 0.03, { f: 3200, q: 2, vol: 0.3, attack: 0.002 });
        k.noise(t + 0.09, 0.05, { f: 1400, q: 1.5, vol: 0.45, attack: 0.002 }); k.tone(190, t + 0.09, 0.12, { to: 90, vol: 0.35, attack: 0.003 });
      },
      // zwei kurze, helle Töne nach oben
      doppelton: (k, t) => { k.tone(G5, t, 0.09, { type: 'triangle', vol: 0.2 }); k.tone(C6, t + 0.085, 0.2, { type: 'triangle', vol: 0.2 }); },
      // ein voller, runder Tastendruck
      taste: (k, t) => { k.tone(C5, t, 0.22, { type: 'triangle', vol: 0.24, attack: 0.004 }); k.tone(C5 / 2, t, 0.26, { vol: 0.22, attack: 0.004 }); k.noise(t, 0.02, { f: 2500, vol: 0.12, attack: 0.002 }); }
    },
    richtig: {
      show: (k, t) => {
        [[G5 / 2, 0], [C5, 0.13], [E5, 0.26]].forEach(([f, x]) => k.brass(f, t + x, 0.14, 0.11));
        [E5 / 2, G5 / 2, C5, G5].forEach((f) => k.brass(f, t + 0.39, 0.85, 0.08));
        k.kick(t + 0.39, 0.35); k.cymbal(t + 0.39, 1, 0.09);
      },
      glocken: (k, t) => { [G5, C6, E6, G6].forEach((f, i) => k.bell(f, t + i * 0.1, 0.13, 1)); [C6, E6, G6].forEach((f) => k.bell(f, t + 0.45, 0.09, 1.6)); }
    },
    // sehr kurz und beiläufig, damit es niemanden bloßstellt
    falsch: {
      show: (k, t) => { k.tone(247, t, 0.13, { type: 'triangle', vol: 0.26 }); k.tone(185, t + 0.12, 0.22, { type: 'triangle', vol: 0.26 }); },
      glocken: (k, t) => { k.bell(E5, t, 0.12, 0.25); k.bell(C5, t + 0.12, 0.13, 0.45); }
    },
    // Balken steigen 4 s, Sprung 0,5 s, dann stehen Prozente und Punkte
    abstimmung: {
      show: (k, t) => {
        k.roll(t, 4.4, 0.22);
        [C5 / 2, E5 / 2, G5 / 2, C5].forEach((f) => k.brass(f, t + 4.5, 0.9, 0.09));
        k.kick(t + 4.5, 0.5); k.cymbal(t + 4.5, 1.5, 0.14);
      },
      glocken: (k, t) => {
        const run = [C5, D5, E5, G5, A5, C6];
        for (let x = 0, i = 0; x < 4.4; i++) { const p = x / 4.4; k.bell(run[i % 6] * (p > 0.5 ? 2 : 1), t + x, 0.05 + 0.06 * p, 0.35); x += 0.2 - 0.12 * p; }
        [C5, E5, G5, C6, G6].forEach((f) => k.bell(f, t + 4.5, 0.1, 2.2));
      }
    },
    // Punkte zählen 3 s hoch, nach 3,3 s erscheint „Gewinner“
    endstand: {
      show: (k, t) => {
        k.roll(t, 3.2, 0.22);
        const s = t + 3.3, ch = (n, x, d) => n.forEach((f) => k.brass(f, s + x, d, 0.075));
        ch([G5 / 2, C5], 0, 0.13); ch([G5 / 2, C5], 0.16, 0.13); ch([G5 / 2, C5], 0.32, 0.13);
        ch([C5 / 2, G5 / 2, C5, E5], 0.48, 0.42); ch([D5 / 2, G5 / 2, D5], 0.94, 0.2);
        ch([C5 / 2, G5 / 2, C5, E5, G5], 1.18, 1.5);
        k.kick(s, 0.5); k.kick(s + 0.48, 0.4); k.kick(s + 1.18, 0.5); k.cymbal(s + 1.18, 2, 0.15);
      },
      glocken: (k, t) => {
        for (let x = 0, i = 0; x < 3.2; x += 0.11, i++) k.bell([C6, G5][i % 2], t + x, 0.03 + 0.07 * (x / 3.2), 0.3);
        const s = t + 3.3;
        [[G5, 0], [C6, 0.16], [E6, 0.32], [G6, 0.48], [E6, 0.72], [G6, 0.88]].forEach(([f, x]) => k.bell(f, s + x, 0.13, 0.9));
        [C5, G5, C6, E6, G6, C7].forEach((f) => k.bell(f, s + 1.18, 0.09, 2.8));
      }
    }
  };

  /** Klang in einen beliebigen Kontext schreiben (auch OfflineAudioContext). */
  function render(ctx, dest, name, style, t) { SOUNDS[name][style](kit(ctx, dest), t); }

  let ctx = null, master = null;
  const running = new Set();
  const Sound = {
    names: Object.keys(SOUNDS), render,
    /** Browser geben Ton erst nach einer Berührung frei. */
    unlock() {
      try {
        if (!ctx) {
          ctx = new (window.AudioContext || window.webkitAudioContext)();
          master = ctx.createDynamicsCompressor(); master.connect(ctx.destination);
        }
        if (ctx.state !== 'running') return ctx.resume();
      } catch { /* ohne Ton weiter */ }
      return Promise.resolve();
    },
    play(name, style) {
      if (!ctx || ctx.state !== 'running' || !SOUNDS[name]) return;
      const g = ctx.createGain(); g.connect(master);
      running.add(g);
      setTimeout(() => { running.delete(g); g.disconnect(); }, 9000);
      render(ctx, g, name, style, ctx.currentTime + 0.02);
    },
    /** Alles Laufende kurz ausblenden (Rückgängig, Seitenwechsel). */
    stop() {
      running.forEach((g) => { g.gain.setTargetAtTime(0, ctx.currentTime, 0.03); });
    }
  };
  window.Sound = Sound;
})();
