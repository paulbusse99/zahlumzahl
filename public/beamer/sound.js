/* Klänge für Zahl um Zahl. Im Browser erzeugt (Web Audio), nur der Swoosh ist eine Aufnahme.
 * Ton kommt nur vom Beamer, die Tablets laden diese Datei nicht.
 * Jeder Klang ist eine Funktion (k, t): k = Bausteine, t = Startzeit in Sekunden. */
(function () {
  'use strict';

  /** Eine Sekunde Rauschen (für Trommel, Becken, Klicks) */
  function makeNoise(ctx) {
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** Bausteine für einen AudioContext, Ausgabe nach `out`. */
  function kit(ctx, out, buf, swoosh) {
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
      swoosh(t, vol) {
        if (!swoosh) return; // Datei (noch) nicht geladen
        const s = ctx.createBufferSource(), g = ctx.createGain();
        s.buffer = swoosh; g.gain.value = vol; s.connect(g).connect(out); s.start(t);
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

  const C4 = 261.63, D4 = 293.66, E4 = 329.63, G4 = 392, C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99;

  const SOUNDS = {
    // Streifen wischen über das Bild: Swoosh, während sie hereinkommen
    streifen: (k, t) => k.swoosh(t + 0.1, 0.12),
    // Name erscheint in der Lobby
    plopp: (k, t) => k.tone(620, t, 0.16, { to: 180, vol: 0.25 }),
    // Feld leuchtet auf (0,65 s), dann öffnet sich die Frage
    feld: (k, t) => {
      [C4, E4, G4].forEach((f, i) => k.brass(f, t + i * 0.11, 0.13, 0.1));
      k.noise(t + 0.3, 0.4, { f: 500, to: 5000, vol: 0.12, attack: 0.3 });
      [C4, E4, G4, C5].forEach((f) => k.brass(f, t + 0.65, 0.75, 0.08));
      k.kick(t + 0.65, 0.35); k.cymbal(t + 0.65, 0.9, 0.07);
    },
    // Antwort A bis D erscheint
    antwort: (k, t) => { k.tone(420, t, 0.09, { to: 640, vol: 0.16, type: 'triangle' }); k.noise(t, 0.03, { f: 3000, vol: 0.06 }); },
    // Letzte fünf Sekunden, je Sekunde einmal
    tick: (k, t) => { k.tone(1050, t, 0.05, { type: 'triangle', vol: 0.2, attack: 0.002 }); k.noise(t, 0.025, { f: 2600, q: 3, vol: 0.2, attack: 0.002 }); },
    // Timer steht auf 0
    zeitum: (k, t) => { [196, 247, 294].forEach((f) => { k.brass(f, t, 0.28, 0.09); k.brass(f, t + 0.34, 0.8, 0.09); }); },
    // Antwort von vorn eingeloggt: neutral, verrät nichts über richtig/falsch
    einloggen: (k, t) => { k.tone(C5, t, 0.22, { type: 'triangle', vol: 0.24, attack: 0.004 }); k.tone(C4, t, 0.26, { vol: 0.22, attack: 0.004 }); k.noise(t, 0.02, { f: 2500, vol: 0.12, attack: 0.002 }); },
    richtig: (k, t) => {
      [[G4, 0], [C5, 0.13], [E5, 0.26]].forEach(([f, x]) => k.brass(f, t + x, 0.14, 0.11));
      [E4, G4, C5, G5].forEach((f) => k.brass(f, t + 0.39, 0.85, 0.08));
      k.kick(t + 0.39, 0.35); k.cymbal(t + 0.39, 1, 0.09);
    },
    // bewusst sehr kurz und beiläufig, damit es niemanden bloßstellt
    falsch: (k, t) => { k.tone(247, t, 0.13, { type: 'triangle', vol: 0.26 }); k.tone(185, t + 0.12, 0.22, { type: 'triangle', vol: 0.26 }); },
    // Trommelwirbel von `from` bis zur Auflösung nach `hit` Sekunden; Akkord nur, wenn ein Team Punkte bekommt
    abstimmung: (k, t, { from = 0, hit = 0, win = true } = {}) => {
      if (hit > from) k.roll(t + from, hit - from - 0.09, 0.22);
      if (win) [C4, E4, G4, C5].forEach((f) => k.brass(f, t + hit, 0.9, 0.09));
      k.kick(t + hit, 0.5); if (win) k.cymbal(t + hit, 1.5, 0.14);
    },
    // Punkte zählen hoch, nach `hit` Sekunden erscheint „Gewinner“
    endstand: (k, t, { from = 0, hit = 3 } = {}) => {
      k.roll(t + from, hit - from - 0.09, 0.22);
      const s = t + hit, ch = (n, x, d) => n.forEach((f) => k.brass(f, s + x, d, 0.075));
      ch([G4, C5], 0, 0.13); ch([G4, C5], 0.16, 0.13); ch([G4, C5], 0.32, 0.13);
      ch([C4, G4, C5, E5], 0.48, 0.42); ch([D4, G4, D5], 0.94, 0.2);
      ch([C4, G4, C5, E5, G5], 1.18, 1.5);
      k.kick(s, 0.5); k.kick(s + 0.48, 0.4); k.kick(s + 1.18, 0.5); k.cymbal(s + 1.18, 2, 0.15);
    }
  };

  let ctx = null, master = null, noiseBuf = null, swooshBuf = null;
  const running = new Set();
  const Sound = {
    on: true,        // Schalter der Spielleitung
    onChange: null,  // wird gerufen, wenn der Browser den Ton freigibt oder sperrt
    log: null,       // Tests: Array, in das gespielte Klänge geschrieben werden
    /** false, solange der Browser den Ton noch bis zur ersten Berührung sperrt */
    get ready() { return !!ctx && ctx.state === 'running'; },
    unlock() {
      try {
        if (!ctx) {
          ctx = new (window.AudioContext || window.webkitAudioContext)();
          master = ctx.createDynamicsCompressor(); master.connect(ctx.destination);
          noiseBuf = makeNoise(ctx);
          // SFX Kit by Wyzowl, „Whoosh, medium and soft“, CC0
          fetch('beamer/sounds/swoosh.wav').then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((b) => { swooshBuf = b; }).catch(() => {});
          ctx.onstatechange = () => { if (Sound.onChange) Sound.onChange(); };
        }
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
      } catch { /* ohne Ton weiter */ }
    },
    play(name, opts) {
      if (!this.on || !this.ready) return;
      if (this.log) this.log.push(name);
      try {
        const g = ctx.createGain(); g.connect(master);
        running.add(g);
        setTimeout(() => { running.delete(g); g.disconnect(); }, 9000);
        // Auflösung um die Verzögerung der Lautsprecher vorziehen, damit sie mit dem Bild zusammenfällt
        const lag = Math.min(0.3, ctx.outputLatency || ctx.baseLatency || 0);
        const o = opts && opts.hit ? { ...opts, hit: opts.hit - lag } : opts;
        SOUNDS[name](kit(ctx, g, noiseBuf, swooshBuf), ctx.currentTime + 0.01, o);
      } catch { /* ohne Ton weiter */ }
    },
    /** Alles Laufende kurz ausblenden (Rückgängig, Seitenwechsel, stumm). */
    stop() {
      running.forEach((g) => g.gain.setTargetAtTime(0, ctx.currentTime, 0.03));
    }
  };
  // Browser geben Ton erst nach einer Berührung frei (Touch: erst beim Loslassen)
  ['pointerdown', 'pointerup', 'click', 'keydown'].forEach((ev) => addEventListener(ev, () => { if (!Sound.ready) Sound.unlock(); }, true));
  window.Sound = Sound;
})();
