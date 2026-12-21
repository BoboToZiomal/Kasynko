/* Diabełskie Kasyno – dźwięki generowane w przeglądarce (Web Audio), bez plików audio.
   Sound.play('card'), Sound.play('win') itd. Wyciszenie zapamiętywane w przeglądarce.
   Jeden kontekst audio dla całej strony (gry biorą go z Sound.context()): odblokowany raz, działa wszędzie. */
'use strict';

const Sound = (() => {
  let ctx = null, master = null, bus = null, noiseBuf = null;
  let base = 0;                                          // przesunięcie w czasie dla Sound.later
  let enabled = true;
  try { enabled = localStorage.getItem('dk.sound') !== 'off'; } catch { /* brak dostępu */ }

  let ran = false, tapAt = -Infinity;                    // czy kontekst już kiedyś grał; chwila ostatniego dotknięcia
  const tapped = () => performance.now() - tapAt < 1000;

  /** Wspólny kontekst. Wznawiany tylko wtedy, gdy przeglądarka może się zgodzić: po dotknięciu albo gdy już kiedyś grał.
      Safari na iPhonie ma też stan „interrupted” (blokada telefonu, inna aplikacja), dlatego sprawdzamy „nie gra”. */
  function ac() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
      master = ctx.createGain();
      master.gain.value = 0.5;
      const comp = ctx.createDynamicsCompressor();          // łagodzi nakładające się dźwięki
      master.connect(comp); comp.connect(ctx.destination);
      newBus();
    }
    if (ctx.state === 'running') ran = true;
    else if (ran || tapped()) ctx.resume()?.catch(() => { /* jeszcze nie wolno – następne dotknięcie spróbuje znowu */ });
    return ctx;
  }
  // Przeglądarki pozwalają na dźwięk dopiero po geście użytkownika. Przy dotyku liczy się oderwanie palca (pointerup, touchend),
  // samo dotknięcie nie wystarcza. Nasłuch zostaje na stałe: po przerwaniu dźwięku następne dotknięcie włącza go znowu.
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach((ev) => window.addEventListener(ev, (e) => {
    if (ev === 'pointerdown' && e.pointerType !== 'mouse') return;
    tapAt = performance.now();
    if (enabled) ac();
  }, { capture: true, passive: true }));

  /** Powrót na stronę (odblokowany telefon, inna aplikacja, przycisk „wstecz”): wznawia dźwięk, jeśli nie jest wyciszony. */
  let wakeTimer = 0;
  function wake() {
    clearTimeout(wakeTimer);
    if (!ctx || !enabled || document.visibilityState === 'hidden') return;
    if (ctx.state !== 'running') newBus();                // dźwięki sprzed przerwy są już nieaktualne
    ac();
    // Safari potrafi wrócić z kontekstem „running”, w którym czas stoi i nic nie słychać – pomaga wstrzymanie i wznowienie
    const t = ctx.currentTime;
    wakeTimer = setTimeout(() => {
      if (ctx.state === 'running' && ctx.currentTime === t) ctx.suspend().then(() => { if (enabled) ac(); }).catch(() => { /* dźwięk nie jest krytyczny */ });
    }, 400);
  }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);

  /** Osobna szyna – Sound.cancel() odcina zaplanowane dźwięki (np. po wyjściu z gry). */
  function newBus() {
    if (bus) { try { bus.disconnect(); } catch { /* już odłączona */ } }
    bus = ctx.createGain();
    bus.connect(master);
  }

  function noise() {
    if (noiseBuf) return noiseBuf;
    const len = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  /** Ton: częstotliwość, czas, opcje (kształt fali, głośność, opóźnienie, poślizg, filtr). */
  function tone(freq, dur, o = {}) {
    const t = ctx.currentTime + base + (o.delay || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t + dur);
    const vol = o.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack ?? 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = o.filter;
      osc.connect(f); node = f;
    }
    node.connect(g); g.connect(bus);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  /** Szum przefiltrowany – szelest kart, toczenie kulki, wybuch. */
  function hiss(dur, o = {}) {
    const t = ctx.currentTime + base + (o.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = noise();
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.filterType || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 3000, t);
    if (o.slideTo) f.frequency.exponentialRampToValueAtTime(o.slideTo, t + dur);
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    const vol = o.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack ?? 0.01));
    if (o.sustain) g.gain.setValueAtTime(vol, t + dur * o.sustain);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(bus);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  const S = {
    click: () => tone(880, 0.04, { type: 'triangle', vol: 0.07 }),
    chip: () => {                                        // żeton na stole
      hiss(0.035, { freq: 5200, q: 1.5, vol: 0.18 });
      tone(2300, 0.05, { type: 'triangle', vol: 0.12 });
      tone(1700, 0.07, { type: 'triangle', vol: 0.1, delay: 0.035 });
    },
    card: () => {                                        // rozdanie karty – cichy, krótki szelest
      hiss(0.11, { freq: 2800, slideTo: 1600, q: 0.7, vol: 0.11, attack: 0.008 });
      tone(190, 0.045, { vol: 0.035, delay: 0.085 });
    },
    flip: () => hiss(0.07, { freq: 3600, q: 0.9, vol: 0.12 }),
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.17, delay: i * 0.09 })),
    bigwin: () => {
      [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.28, { type: 'triangle', vol: 0.17, delay: i * 0.08 }));
      [0.5, 0.62, 0.74].forEach((d) => tone(2093, 0.25, { vol: 0.08, delay: d }));
    },
    lose: () => {
      tone(330, 0.25, { type: 'sawtooth', vol: 0.08, filter: 900 });
      tone(247, 0.4, { type: 'sawtooth', vol: 0.08, delay: 0.2, filter: 700 });
    },
    push: () => { tone(660, 0.12, { type: 'triangle', vol: 0.13 }); tone(660, 0.14, { type: 'triangle', vol: 0.13, delay: 0.16 }); },
    tick: (v = 1) => { tone(3000, 0.015, { type: 'square', vol: 0.035 * v, filter: 5000 }); hiss(0.012, { freq: 6000, vol: 0.06 * v }); },
    /** Kulka toczy się po drewnianym torze: gęste, drobne stuknięcia, które z prędkością kulki rzedną i cichną. */
    roll: (ms = 7200) => {
      const T = ms / 1000, end = T * 0.6;              // po 60% czasu kulka spada z toru na przegródki
      let t = 0.06;
      while (t < end) {
        const u = t / T, sp = (1 - u) * (1 - u);       // prędkość kulki (jak w animacji)
        const v = 0.35 + 0.65 * sp;
        tone(2300 + Math.random() * 900, 0.016, { type: 'triangle', vol: 0.05 * v, delay: t, attack: 0.002 });
        if (Math.random() < 0.5) hiss(0.01, { freq: 4200, q: 2, vol: 0.035 * v, delay: t + 0.004, attack: 0.002 });
        t += 1 / (9 + 36 * sp) * (0.8 + Math.random() * 0.4);
      }
    },
    fret: (v = 1) => {                                   // kulka uderza w przegródkę
      tone(1500 + Math.random() * 700, 0.03, { type: 'triangle', vol: 0.11 * v, attack: 0.002 });
      hiss(0.014, { freq: 3800, q: 1.5, vol: 0.07 * v, attack: 0.002 });
    },
    whoosh: () => { hiss(0.55, { freq: 500, slideTo: 2400, q: 0.7, vol: 0.13, attack: 0.18 }); hiss(0.4, { freq: 1800, slideTo: 700, q: 0.9, vol: 0.05, delay: 0.25 }); },   // przejście plansza → koło
    ballDrop: () => [0, 0.12, 0.21, 0.27, 0.31].forEach((d, i) => {   // kulka wpada do kieszeni i się uspokaja
      tone(1700 - i * 120, 0.03, { type: 'triangle', vol: 0.1 * (1 - i * 0.17), delay: d, attack: 0.002 });
      hiss(0.012, { freq: 3500, q: 1.5, vol: 0.05 * (1 - i * 0.17), delay: d, attack: 0.002 });
    }),
    peg: (p = 0) => tone(1250 + p * 500 + Math.random() * 160, 0.05, { type: 'triangle', vol: 0.045, attack: 0.002 }),   // kulka o kołek
    plinkoLand: (m = 0) => {                             // kulka w przegródce – im większy mnożnik, tym radośniej
      m = Number(m);
      if (m < 1) { tone(300, 0.12, { type: 'triangle', vol: 0.09 }); return; }
      if (m < 2) { tone(660, 0.1, { type: 'triangle', vol: 0.1 }); tone(880, 0.14, { type: 'triangle', vol: 0.1, delay: 0.07 }); return; }
      const notes = m >= 50 ? [523, 659, 784, 1047, 1319, 1568] : m >= 10 ? [659, 784, 1047, 1319] : [784, 1047, 1319];
      notes.forEach((f, i) => tone(f, 0.2, { type: 'triangle', vol: 0.14, delay: i * 0.07 }));
    },
    punch: (v = 2) => {                                  // cios przy mnożniku BUM – mocniejszy przy większym mnożniku
      const k = Math.min(1, 0.55 + Math.log10(Math.max(2, v)) / 4);
      tone(110, 0.22, { vol: 0.45 * k, slide: 45 });
      hiss(0.16, { filterType: 'lowpass', freq: 1800, slideTo: 200, vol: 0.35 * k, attack: 0.003 });
      tone(700 + Math.min(v, 100) * 6, 0.12, { type: 'triangle', vol: 0.08, delay: 0.05 });
    },
    reelStart: () => hiss(0.4, { freq: 1500, slideTo: 3500, q: 0.6, vol: 0.12 }),
    reelStop: () => { tone(120, 0.1, { vol: 0.3 }); hiss(0.05, { freq: 1400, vol: 0.12 }); },
    dice: () => {
      for (let i = 0; i < 7; i++) {
        const d = i * 0.06 + Math.random() * 0.04;
        hiss(0.03, { freq: 2500 + Math.random() * 2000, q: 2, vol: 0.2 - i * 0.02, delay: d });
        tone(700 + Math.random() * 500, 0.03, { type: 'triangle', vol: 0.05, delay: d });
      }
    },
    gem: (step = 0) => {
      const f = 880 * Math.pow(2, Math.min(step, 24) / 12);
      tone(f, 0.3, { vol: 0.16 }); tone(f * 1.5, 0.35, { vol: 0.08, delay: 0.04 });
    },
    bomb: () => {
      hiss(0.9, { filterType: 'lowpass', freq: 1200, slideTo: 90, vol: 0.55, attack: 0.005 });
      tone(95, 0.6, { vol: 0.45, slide: 32 });
    },
    cashout: () => { tone(1319, 0.14, { type: 'triangle', vol: 0.18 }); tone(1760, 0.32, { type: 'triangle', vol: 0.18, delay: 0.09 }); },
    launch: () => tone(180, 0.9, { type: 'sawtooth', vol: 0.05, slide: 520, filter: 1100, attack: 0.1 }),
    countdown: () => tone(1050, 0.06, { vol: 0.09 }),
    myturn: () => { tone(988, 0.12, { type: 'triangle', vol: 0.15 }); tone(1319, 0.2, { type: 'triangle', vol: 0.15, delay: 0.12 }); },
    bonus: () => [1047, 1319, 1568, 2093, 2637].forEach((f, i) => tone(f, 0.18, { vol: 0.12, delay: i * 0.06 })),
    achieve: (big = false) => {                          // odblokowane osiągnięcie – krótka fanfara, przy rzadkich dłuższa
      [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.14, delay: i * 0.08 }));
      tone(2093, 0.5, { vol: 0.08, delay: 0.34 });
      if (big) [1568, 1976, 2349, 3136].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.1, delay: 0.6 + i * 0.07 }));
      hiss(0.4, { freq: 6000, q: 0.8, vol: 0.05, delay: 0.3 });
    },
    coins: () => [0, 0.05, 0.11, 0.16, 0.23, 0.3].forEach((d, i) => tone(2400 + (i % 3) * 300, 0.06, { type: 'triangle', vol: 0.08, delay: d, attack: 0.002 })),
    error: () => tone(190, 0.16, { type: 'square', vol: 0.05, filter: 700 }),
    // wielka wygrana: fanfara przy wejściu na próg (0 duża … 4 max) – każdy próg wyżej, dłużej i bogaciej
    bigTier: (lvl = 0) => {
      const root = [392, 440, 494, 523, 587][Math.min(4, lvl)], ch = [1, 1.26, 1.5, 2];
      const n = 3 + Math.min(4, lvl);
      for (let i = 0; i < n; i++) tone(root * ch[i % 4] * (i >= 4 ? 2 : 1), 0.2 + lvl * 0.03, { type: 'triangle', vol: 0.13, delay: i * 0.075 });
      [1, 1.26, 1.5].forEach((m) => tone(root * m / 2, 0.75 + lvl * 0.15, { type: 'sawtooth', vol: 0.035 + lvl * 0.008, filter: 1600 + lvl * 500, attack: 0.03, delay: n * 0.075 }));
      if (lvl >= 2) hiss(0.5, { freq: 7000, q: 0.5, vol: 0.05 + lvl * 0.01, delay: n * 0.075 });
      if (lvl >= 3) tone(55 * (1 + lvl / 8), 0.6, { type: 'sine', vol: 0.25, slide: 40 });
    },
    // wielka wygrana: końcowa kwota – akord + brzęk monet
    bigEnd: (lvl = 0) => {
      const root = [523, 587, 659, 698, 784][Math.min(4, lvl)];
      [1, 1.26, 1.5, 2].forEach((m, i) => tone(root * m, 0.9 + lvl * 0.2, { type: 'triangle', vol: 0.12, delay: i * 0.04, attack: 0.01 }));
      [0, 0.06, 0.13, 0.19, 0.27, 0.34, 0.42].forEach((d, i) => tone(2300 + (i % 4) * 350, 0.07, { type: 'triangle', vol: 0.07, delay: 0.15 + d, attack: 0.002 }));
    },
    // fajerwerk: stłumiony huk i trzask iskier
    pop: () => {
      tone(140, 0.25, { type: 'sine', vol: 0.12, slide: 50 });
      hiss(0.35, { freq: 4500, q: 0.6, vol: 0.035, delay: 0.05 });
      [0.08, 0.13, 0.19, 0.24].forEach((d) => tone(3000 + Math.random() * 2500, 0.03, { type: 'square', vol: 0.012, delay: d, attack: 0.001 }));
    },
    // moneta odbija się od dołu ekranu (cichy brzęk)
    clink: (v = 1) => tone(2600 + Math.random() * 1400, 0.05, { type: 'triangle', vol: 0.025 + 0.03 * v, attack: 0.002 }),
    // ── Piekielny Wyścig ──
    hoof: (v = 1) => {                                   // jedno uderzenie kopyta o ziemię (głuchy stuk + piasek)
      tone(95 + Math.random() * 30, 0.09, { vol: 0.12 * v, slide: 55, attack: 0.002 });
      hiss(0.05, { freq: 900 + Math.random() * 500, q: 1.2, vol: 0.05 * v, attack: 0.002 });
    },
    crowd: (dur = 2, k = 1) => {                         // pomruk i wrzawa trybun (narasta i opada)
      hiss(dur, { freq: 650, q: 0.6, vol: 0.07 * k, attack: dur * 0.35 });
      hiss(dur * 0.9, { freq: 1500, slideTo: 1900, q: 1.4, vol: 0.035 * k, attack: dur * 0.4, delay: 0.05 });
      tone(140, dur, { type: 'sawtooth', vol: 0.012 * k, filter: 420, attack: dur * 0.4 });
    },
    horn: () => {                                        // róg piekielny: start biegu
      [[147, 0], [220, 0.02], [294, 0.04]].forEach(([f, d]) => {
        tone(f, 1.25, { type: 'sawtooth', vol: 0.06, filter: 900, attack: 0.09, delay: d });
        tone(f * 1.006, 1.2, { type: 'sawtooth', vol: 0.03, filter: 700, attack: 0.12, delay: d + 0.03 });
      });
      tone(110, 1.3, { type: 'triangle', vol: 0.08, attack: 0.1 });
    },
  };

  let lastTick = 0;
  const subs = new Set();
  return {
    play(name, ...args) {
      if (!enabled || !S[name]) return;
      const a = ac();
      // zablokowany dźwięk przepada – inaczej wszystkie zaległe zagrałyby naraz przy pierwszym dotknięciu
      if (!a || (a.state !== 'running' && !tapped())) return;
      if (name === 'tick' || name === 'fret' || name === 'peg' || name === 'clink' || name === 'hoof') { const n = performance.now(); if (n - lastTick < 35) return; lastTick = n; }
      try { S[name](...args); } catch { /* dźwięk nie jest krytyczny */ }
    },
    /** Dźwięk z opóźnieniem w ms (np. do animacji rozdawania kart). */
    later(ms, name, ...args) {
      if (!enabled || !S[name]) return;
      const a = ac();
      if (!a) return;
      if (a.state !== 'running') { setTimeout(() => this.play(name, ...args), ms); return; }
      // planowanie zegarem audio: równe odstępy, bez kumulacji dźwięków po powrocie do karty przeglądarki
      base = Math.max(0, ms) / 1000;
      try { S[name](...args); } catch { /* dźwięk nie jest krytyczny */ } finally { base = 0; }
    },
    /** Ucisza dźwięki zaplanowane na później (wywoływane przy zmianie strony). */
    cancel() { if (ctx && bus) newBus(); },
    get enabled() { return enabled; },
    /** Wspólny kontekst Web Audio dla warstw gier (np. muzyka automatu); null, gdy dźwięk wyłączony lub brak Web Audio.
        Tworzy kontekst tylko, gdy już powstał po geście użytkownika albo create = true. */
    context(create = false) { if (!enabled || (!ctx && !create)) return null; return ac(); },
    /** Powiadomienie o przełączeniu globalnego przycisku dźwięku: fn(enabled). Zwraca funkcję wypisania. */
    onToggle(fn) { subs.add(fn); return () => subs.delete(fn); },
    toggle() {
      enabled = !enabled;
      try { localStorage.setItem('dk.sound', enabled ? 'on' : 'off'); } catch { /* brak dostępu */ }
      if (enabled) this.play('chip');
      else this.cancel();                                // wyciszenie ucina też dźwięki już zaplanowane
      subs.forEach((fn) => { try { fn(enabled); } catch { /* słuchacz nie jest krytyczny */ } });
      return enabled;
    },
  };
})();
