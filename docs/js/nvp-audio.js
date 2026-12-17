/* Drezdenko kontra Chybice – muzyka i warstwy dźwięku (Web Audio, bez plików audio).
   Warstwy:
   - tło: muzyka dnia (festynowy „um-pa” w G-dur) albo nocnej ustawki w czasie bitki (e-moll, szybsza)
          + gwar publiczności i trzask ognia nocą,
   - bębny: szum kręcenia (od startu do zatrzymania ostatniego bębna) i narastanie przy bębnach z napięciem,
   - walka: gong na start, bojowe bębny w muzyce, wiwaty tłumu,
   - wielka wygrana: muzyka się ścisza (ducking), wiwaty.
   Krótkie efekty (stop bębna, cios, monety, fanfary progów) gra wspólny Sound ze sound.js.
   Wszystko idzie za globalnym przyciskiem dźwięku strony (Sound.enabled); muzyka ma osobny suwak głośności.
   Muzyka jest oryginalna: proste wzory i melodie generowane poniżej (stałe ziarno – za każdym razem te same). */
'use strict';

const NvPAudio = (() => {
  const SND = () => (typeof Sound !== 'undefined' ? Sound : null);
  let ctx = null, comp = null, musicG = null, themeG = null, sfxG = null, noiseBuf = null;
  let want = false, vol = 0.4, duckK = 1, theme = 'day', pend = null, switchAt = null, fightOn = false;
  let timer = null, step = 0, nextT = 0, amb = null, reel = null, unsub = null;

  // ── pomocnicze ──
  const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function graph() {
    if (comp) return;
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(ctx.destination);
    musicG = ctx.createGain(); musicG.gain.value = 0; musicG.connect(comp);
    themeG = ctx.createGain(); themeG.gain.value = 1; themeG.connect(musicG);
    sfxG = ctx.createGain(); sfxG.gain.value = 0.5; sfxG.connect(comp);
    const len = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  /** Ton z obwiednią: typ fali, częstotliwość, start, czas, głośność; o: cut (filtr dolnoprzepustowy), slide, attack, dest. */
  function osc(type, f, t, dur, v, o = {}) {
    const s = ctx.createOscillator(), g = ctx.createGain();
    s.type = type; s.frequency.setValueAtTime(f, t);
    if (o.slide) s.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t + dur);
    const a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    if (o.hold) g.gain.setValueAtTime(Math.max(0.0002, v), t + a + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let n = s;
    if (o.cut) { const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.cut; f2.Q.value = o.q ?? 0.7; s.connect(f2); n = f2; }
    n.connect(g); g.connect(o.dest || themeG);
    s.start(t); s.stop(t + dur + 0.03);
  }
  /** Szum przez filtr: typ filtra, częstotliwość, start, czas, głośność. */
  function nz(ftype, f, t, dur, v, o = {}) {
    const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    fl.type = ftype; fl.frequency.setValueAtTime(f, t); fl.Q.value = o.q ?? 0.8;
    if (o.slide) fl.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
    const a = o.attack ?? 0.003;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(o.dest || themeG);
    s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.03);
  }
  const kick = (t, v = 0.3) => osc('sine', 150, t, 0.16, v, { slide: 45 });
  const snare = (t, v = 0.16) => { nz('bandpass', 1900, t, 0.13, v); osc('triangle', 200, t, 0.07, v * 0.5); };
  const hat = (t, v = 0.05, open = false) => nz('highpass', 7600, t, open ? 0.09 : 0.03, v);
  const tom = (t, f, v = 0.28) => osc('sine', f, t, 0.24, v, { slide: f * 0.55 });

  // ── utwory: 16 taktów po 16 szesnastek ──
  // DZIEŃ – festyn w G-dur (G D e C G D C D), „um-pa”: bas na 1 i 3, akord na 2 i 4, melodia w taktach 9–16
  const DAY = { bpm: 124, root: 55, chords: [[0, 4, 7], [-5, -1, 2], [-3, 0, 4], [-7, -3, 0], [0, 4, 7], [-5, -1, 2], [-7, -3, 0], [-5, -1, 2]] };
  // NOC – ustawka w e-moll (e e C D e e C H): bas ósemkami, plama akordu, riff w taktach 5–8 i 13–16, przejścia na kotłach
  const NIGHT = { bpm: 136, root: 52, chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5], [0, 3, 7], [0, 3, 7], [-4, 0, 3], [-5, -1, 2]] };
  // melodia dnia (ósemki): 4 takty fraza + powtórka z rozwiązaniem na tonice; dwie odmiany grane na zmianę
  // (pełny cykl ~1 min zamiast pętli co 31 s), riff nocy też w dwóch odmianach
  (function melodies() {
    const scale = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];
    const RH = [[[1, 0, 1, 1, 0, 1, 1, 0], [1, 1, 0, 1, 1, 0, 1, 0], [1, 0, 1, 0, 1, 1, 1, 0], [1, 1, 1, 0, 1, 0, 0, 0]],
      [[1, 1, 1, 0, 1, 1, 0, 0], [1, 0, 1, 0, 1, 0, 1, 1], [1, 1, 0, 1, 0, 1, 1, 0], [1, 0, 1, 1, 1, 0, 0, 0]]];
    DAY.mel = [1977, 3141].map((seed, v) => {
      const R = rng(seed), phrase = [];
      let prev = v ? 12 : 7;
      for (let b = 0; b < 4; b++) {
        const ch = DAY.chords[b].map((c) => ((c % 12) + 12) % 12), rh = RH[v][b];
        phrase.push(rh.map((on, i) => {
          if (!on) return null;
          const pool = scale.filter((s) => Math.abs(s - prev) <= 5);
          const tones = pool.filter((s) => ch.includes(s % 12));
          const n = (i % 2 === 0 && tones.length) || R() < 0.6 ? (tones.length ? tones : pool)[Math.floor(R() * (tones.length || pool.length))] : pool[Math.floor(R() * pool.length)];
          prev = n; return n;
        }));
      }
      return [...phrase, ...phrase.slice(0, 3), v ? [12, null, 11, null, 7, null, null, null] : [7, null, 4, null, 0, null, null, null]];   // takty 9–16
    });
    const pent = [0, 3, 5, 7, 10, 12], riffRh = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0];
    NIGHT.riff = [2024, 2718].map((seed, v) => {
      const R2 = rng(seed);
      const riff = riffRh.map((on) => (on ? pent[Math.floor(R2() * pent.length)] : null));
      riff[0] = 0; riff[8] = v ? 3 : 7;
      return riff;
    });
  })();

  function dayStep(s, t, spb) {
    const bar = Math.floor(s / 16) % 16, i = s % 16, ch = DAY.chords[bar % 8], r = DAY.root, mel = DAY.mel[Math.floor(s / 256) % 2];
    // perkusja
    if (i === 0 || i === 8) kick(t, fightOn ? 0.36 : 0.28);
    if (fightOn && (i === 4 || i === 12)) kick(t, 0.22);
    if (i === 4 || i === 12) snare(t, 0.12);
    if (i % 4 === 2) hat(t, 0.05, i === 14);
    if (fightOn && (i === 10 || i === 11 || i === 14 || i === 15)) tom(t, i < 12 ? 150 : 110, 0.2);
    // bas: pryma na 1, kwinta niżej na 3 (polka)
    if (i === 0) osc('sawtooth', midi(r - 12 + ch[0]), t, spb * 3.2, 0.13, { cut: 900 });
    if (i === 8) osc('sawtooth', midi(r - 12 + ch[0] + (ch[0] > -6 ? -5 : 7)), t, spb * 3.2, 0.12, { cut: 900 });
    // akord („harmonia”: kwadrat przez filtr) na 2 i 4 + przedtakt
    if (!fightOn && (i === 4 || i === 12 || i === 14)) ch.forEach((c) => osc('square', midi(r + c + 12), t, spb * (i === 14 ? 1.2 : 1.8), 0.04, { cut: 2400 }));
    // melodia w drugiej połowie (takty 9–16), co ósemkę
    if (!fightOn && bar >= 8 && i % 2 === 0) {
      const n = mel[bar - 8][i / 2];
      if (n !== null && n !== undefined) {
        const last = bar === 15;
        osc('triangle', midi(r + 12 + n), t, last && i === 4 ? spb * 7 : spb * 1.7, 0.13, { cut: 4000, attack: 0.01 });
        osc('square', midi(r + 12 + n), t, spb * 1.2, 0.018, { cut: 2600 });
      }
    }
  }
  function nightStep(s, t, spb) {
    const bar = Math.floor(s / 16) % 16, i = s % 16, ch = NIGHT.chords[bar % 8], r = NIGHT.root, riff = NIGHT.riff[Math.floor(s / 256) % 2];
    if (i % 4 === 0) kick(t, 0.32);
    if (i === 14 && bar % 2) kick(t, 0.2);
    if (i === 4 || i === 12) snare(t, 0.14);
    hat(t, i % 2 ? 0.04 : 0.018, i % 8 === 6);
    if ((bar % 8 === 7 && i >= 8) || fightOn && (i === 2 || i === 3 || i === 10 || i === 11)) tom(t, [190, 170, 150, 130, 115, 100, 92, 85][i % 8], 0.22);
    // bas ósemkami
    if (i % 2 === 0) osc('sawtooth', midi(r - 12 + ch[0]), t, spb * 1.6, i === 0 ? 0.12 : 0.085, { cut: 850 });
    // plama akordu na cały takt
    if (i === 0) ch.forEach((c) => osc('sawtooth', midi(r + c + 12), t, spb * 16, 0.024, { cut: 1500, attack: 0.25, hold: spb * 10 }));
    // riff (takty 5–8 i 13–16), bez niego w czasie walki
    if (!fightOn && bar % 8 >= 4) {
      const n = riff[i];
      if (n !== null) osc('square', midi(r + 12 + n + (ch[0] < -3 ? ch[0] : 0)), t, spb * 0.9, 0.06, { cut: 3000 });
    }
  }

  // ── harmonogram (planowanie z wyprzedzeniem na zegarze audio) ──
  function tick() {
    if (!ctx) return;
    const now = ctx.currentTime;
    if (nextT < now - 0.25) nextT = now + 0.05;   // po zawieszeniu karty – bez nadrabiania zaległych nut
    const music = vol > 0.001;
    while (nextT < now + 0.16) {
      if (switchAt !== null && nextT >= switchAt) { theme = pend; pend = null; switchAt = null; step = 0; }
      const T = theme === 'night' ? NIGHT : DAY, spb = 60 / T.bpm / 4;
      if (music) (theme === 'night' ? nightStep : dayStep)(step, nextT, spb);
      nextT += spb; step = (step + 1) % 512;   // 2 × 16 taktów (dwie odmiany melodii)
    }
    // nocą: trzask ognia w beczkach
    if (amb && Math.random() < 0.12) nz('highpass', 2500 + Math.random() * 3000, now + 0.02 + Math.random() * 0.05, 0.008 + Math.random() * 0.02, 0.02 + Math.random() * 0.05, { dest: sfxG });
  }
  const musicTarget = () => vol * 1.5 * duckK;
  function setMusicGain(tc = 0.25) { if (musicG) musicG.gain.setTargetAtTime(timer ? musicTarget() : 0, ctx.currentTime, tc); }

  /** Gwar publiczności (pętla szumu z wolnym falowaniem) – nocna ustawka. */
  function ambOn() {
    if (amb || !ctx) return;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = 'bandpass'; f.frequency.value = 480; f.Q.value = 0.45;
    g.gain.value = 0; g.gain.setTargetAtTime(0.05, ctx.currentTime, 0.8);
    lfo.frequency.value = 0.27; lg.gain.value = 0.018; lfo.connect(lg); lg.connect(g.gain);
    s.connect(f); f.connect(g); g.connect(sfxG);
    s.start(); lfo.start();
    amb = { s, g, lfo };
  }
  function ambOff() {
    if (!amb) return;
    const a = amb; amb = null;
    a.g.gain.cancelScheduledValues(ctx.currentTime);
    a.g.gain.setTargetAtTime(0, ctx.currentTime, 0.35);
    a.s.stop(ctx.currentTime + 1.5); a.lfo.stop(ctx.currentTime + 1.5);
  }

  /** Czy warstwy mogą grać: gra otwarta, globalny dźwięk włączony, karta widoczna, kontekst audio jest. */
  function sync() {
    const S = SND();
    const live = want && S && S.enabled && document.visibilityState !== 'hidden';
    if (live && !ctx) ctx = S.context(false);
    if (live && ctx) {
      graph();
      if (!timer) {
        nextT = ctx.currentTime + 0.08;
        timer = setInterval(tick, 30);
        musicG.gain.cancelScheduledValues(ctx.currentTime);
        musicG.gain.setValueAtTime(0, ctx.currentTime);
        musicG.gain.setTargetAtTime(musicTarget(), ctx.currentTime, 0.6);   // łagodne wejście
      }
      if ((pend || theme) === 'night') ambOn(); else ambOff();
    } else if (timer || amb || reel) {
      clearInterval(timer); timer = null;
      if (ctx && musicG) { musicG.gain.cancelScheduledValues(ctx.currentTime); musicG.gain.setTargetAtTime(0, ctx.currentTime, 0.08); }
      ambOff(); reels(false);
    }
  }
  const sfxOk = () => !!(timer && ctx);
  const onGesture = () => sync();
  const onVis = () => sync();

  /** Szum kręcenia bębnów: pętla szumu z „zapadką” (modulacja amplitudy) + niskie buczenie. */
  function reels(on) {
    if (on) {
      if (reel || !sfxOk()) return;
      const t = ctx.currentTime;
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), am = ctx.createOscillator(), ag = ctx.createGain(), hum = ctx.createOscillator(), hf = ctx.createBiquadFilter();
      s.buffer = noiseBuf; s.loop = true;
      f.type = 'bandpass'; f.frequency.value = 1150; f.Q.value = 0.9;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.12);
      am.type = 'square'; am.frequency.value = 17; ag.gain.value = 0.035; am.connect(ag); ag.connect(g.gain);
      hum.type = 'sawtooth'; hum.frequency.value = 68; hf.type = 'lowpass'; hf.frequency.value = 220;
      s.connect(f); f.connect(g); hum.connect(hf); hf.connect(g); g.connect(sfxG);
      s.start(t); am.start(t); hum.start(t);
      reel = { s, g, am, hum };
    } else if (reel) {
      const r = reel, t = ctx.currentTime; reel = null;
      r.g.gain.cancelScheduledValues(t); r.g.gain.setTargetAtTime(0.0001, t, 0.06);
      [r.s, r.am, r.hum].forEach((n) => n.stop(t + 0.4));
    }
  }
  /** Napięcie (bęben z 2 znakami BITKA): narastający ton i szum. */
  function tension() {
    if (!sfxOk()) return;
    const t = ctx.currentTime;
    osc('sawtooth', 160, t, 1.15, 0.05, { slide: 640, cut: 1500, attack: 0.3, dest: sfxG });
    nz('highpass', 1200, t, 1.1, 0.05, { slide: 6000, attack: 0.5, dest: sfxG });
  }
  /** Gong na start walki (metaliczne, nieharmoniczne alikwoty), dwa uderzenia. */
  function bell() {
    if (!sfxOk()) return;
    const t = ctx.currentTime;
    [0, 0.26].forEach((d) => [[1, 0.16], [2.76, 0.08], [5.4, 0.04], [8.93, 0.02]].forEach(([m, v]) => osc('sine', 820 * m, t + d, 1.5 / Math.sqrt(m), v, { attack: 0.002, dest: sfxG })));
  }
  /** Wiwaty tłumu: dwa pasma szumu z obwiednią + gwizdy przy większych emocjach. level 0..1. */
  function cheer(level = 0.6, dur = 1.6) {
    if (!sfxOk()) return;
    const t = ctx.currentTime, v = 0.05 + 0.11 * level;
    nz('bandpass', 650, t, dur, v, { q: 0.6, attack: 0.25 });
    nz('bandpass', 1900, t + 0.05, dur * 0.9, v * 0.55, { q: 1, attack: 0.3 });
    const k = level > 0.55 ? 1 + Math.round(level * 2) : 0;
    for (let j = 0; j < k; j++) { const f = 1700 + Math.random() * 900, d = 0.15 + Math.random() * dur * 0.5; osc('sine', f, t + d, 0.35, 0.02, { slide: f * 1.35, attack: 0.04, dest: sfxG }); }
  }

  return {
    /** Wejście do gry: vol – głośność muzyki 0..1. */
    enter(v = 0.4) {
      want = true; vol = Math.max(0, Math.min(1, v)); theme = 'day'; pend = null; switchAt = null; fightOn = false; duckK = 1;
      unsub?.(); unsub = SND()?.onToggle(() => sync()) || null;
      ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, onGesture, { passive: true }));
      document.addEventListener('visibilitychange', onVis);
      sync();
    },
    /** Wyjście z gry: wszystko cichnie. */
    leave() {
      want = false; sync();
      unsub?.(); unsub = null;
      ['pointerdown', 'keydown'].forEach((e) => window.removeEventListener(e, onGesture));
      document.removeEventListener('visibilitychange', onVis);
    },
    volume(v) { vol = Math.max(0, Math.min(1, v)); if (ctx) setMusicGain(0.08); },
    /** Zmiana utworu: 'day' | 'night' (płynne przejście, nowy utwór od początku taktu). */
    theme(name) {
      if ((pend || theme) === name) return;
      if (!timer) { theme = name; pend = null; switchAt = null; sync(); return; }
      const t = ctx.currentTime;
      pend = name; switchAt = t + 0.45;
      themeG.gain.cancelScheduledValues(t);
      themeG.gain.setTargetAtTime(0.0001, t, 0.12);
      themeG.gain.setTargetAtTime(1, switchAt, 0.15);
      if (name === 'night') ambOn(); else ambOff();
    },
    /** Ściszenie muzyki (np. na czas wielkiej wygranej): k = 1 – pełna głośność. */
    duck(k = 1, tc = 0.3) { duckK = k; if (ctx) setMusicGain(tc); },
    fight(on) { fightOn = !!on; },
    reels, tension, bell, cheer,
    /** Stan do testów. */
    state() { return { live: !!timer, theme: pend || theme, vol, duck: duckK, fight: fightOn, reels: !!reel, crowd: !!amb, gain: musicG ? musicG.gain.value : 0 }; },
  };
})();
