/* Diabełskie Kasyno – ruletka 3D: dźwięki z Web Audio (bez plików).
   - toczenie: szum przez filtr pasmowy; wysokość i głośność zależą od prędkości kulki,
   - stuknięcia: krótkie trzaski przy uderzeniu w romb lub przegródkę,
   - wynik: krótki akord.
   Wyciszenie idzie za globalnym przełącznikiem strony (window.Sound), jeśli jest; inaczej – własny stan. */
import { CONFIG } from './config.js';

export function createAudio() {
  let ctx = null, master = null, roll = null, muted = false;
  const site = () => (typeof window !== 'undefined' ? window.Sound : null);
  const enabled = () => (site() ? !!site().enabled : !muted);

  /** AudioContext powstaje dopiero po geście użytkownika (zasada przeglądarek). */
  function ensure() {
    if (ctx || typeof AudioContext === 'undefined') return ctx;
    ctx = new AudioContext();
    master = ctx.createGain(); master.gain.value = CONFIG.audio.volume; master.connect(ctx.destination);
    // szum do toczenia: 2 s, zapętlony
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; }  // „brązowy” szum – głuchy turkot
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4; bp.frequency.value = CONFIG.audio.rollMin;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(bp); bp.connect(g); g.connect(master); src.start();
    roll = { bp, g };
    return ctx;
  }

  return {
    /** Wywołać w obsłudze kliknięcia (np. przy starcie losowania). */
    unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume(); },
    get muted() { return !enabled(); },
    toggle() { if (site() && site().toggle) site().toggle(); else muted = !muted; if (!enabled()) this.rolling(0); return !enabled(); },
    /** Toczenie: speed 0..1 (0 = cisza). Wołane co klatkę; płynne przejścia przez setTargetAtTime. */
    rolling(speed, onRotor = false) {
      if (!ctx || !roll) return;
      const t = ctx.currentTime, s = enabled() ? Math.max(0, Math.min(1, speed)) : 0;
      const { rollMin, rollMax } = CONFIG.audio;
      roll.bp.frequency.setTargetAtTime(rollMin + (rollMax - rollMin) * s * (onRotor ? 0.7 : 1), t, 0.05);
      roll.g.gain.setTargetAtTime(s > 0.01 ? 0.08 + 0.5 * s : 0, t, 0.06);
    },
    /** Stuknięcie o romb / przegródkę; v 0..1 = siła uderzenia. */
    click(v = 0.5, metal = false) {
      if (!ctx || !enabled()) return;
      const t = ctx.currentTime, len = 0.035;
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length * 0.18));
      const src = ctx.createBufferSource(); src.buffer = buf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = metal ? 3800 : 2400 + Math.random() * 900; f.Q.value = 3;
      const g = ctx.createGain(); g.gain.value = 0.15 + 0.6 * v;
      src.connect(f); f.connect(g); g.connect(master); src.start(t);
    },
    /** Wynik: miękki akord (molowy dla czerwonych/czarnych byłby smutny – zawsze jasny, zero niżej). */
    result(zero = false) {
      if (!ctx || !enabled()) return;
      const t = ctx.currentTime, base = zero ? 196 : 262;
      [1, 1.26, 1.5, 2].forEach((m, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.value = base * m;
        g.gain.setValueAtTime(0, t + i * 0.05);
        g.gain.linearRampToValueAtTime(0.12, t + i * 0.05 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0005, t + i * 0.05 + 1.1);
        o.connect(g); g.connect(master); o.start(t + i * 0.05); o.stop(t + i * 0.05 + 1.2);
      });
    },
    dispose() { if (ctx) ctx.close(); ctx = null; roll = null; },
  };
}
