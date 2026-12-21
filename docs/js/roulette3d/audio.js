/* Diabełskie Kasyno – ruletka 3D: dźwięki z Web Audio (bez plików).
   - toczenie: szum przez filtr pasmowy; wysokość i głośność zależą od prędkości kulki,
   - stuknięcia: krótkie trzaski przy uderzeniu w romb lub przegródkę,
   - wynik: krótki akord.
   Kontekst audio i wyciszenie są wspólne dla całej strony (window.Sound z js/sound.js): dźwięk odblokowany pierwszym
   dotknięciem strony działa też tutaj, chociaż koło rusza dopiero po odpowiedzi serwera. */
import { CONFIG } from './config.js?v=136';

export function createAudio() {
  let ctx = null, master = null, roll = null, level = 0, off = null, disposed = false;
  const site = () => (typeof window !== 'undefined' ? window.Sound : null);
  const enabled = () => !!site()?.enabled;

  /** Czy można teraz grać. Przy pierwszym dźwięku buduje warstwy koła na wspólnym kontekście strony. */
  function ready() {
    if (disposed || !enabled()) return false;
    if (!ctx) build(site().context());
    return ctx?.state === 'running';
  }
  function build(shared) {
    if (!shared) return;                                 // nikt jeszcze nie dotknął strony
    ctx = shared;
    master = ctx.createGain(); master.gain.value = CONFIG.audio.volume; master.connect(ctx.destination);
    off = site().onToggle((on) => { master.gain.value = on ? CONFIG.audio.volume : 0; });    // wyciszenie ucina też trwający akord
    // szum do toczenia: 2 s, zapętlony
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; }  // „brązowy” szum – głuchy turkot
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4; bp.frequency.value = CONFIG.audio.rollMin;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(bp); bp.connect(g); g.connect(master); src.start();
    roll = { bp, g, src };
  }

  return {
    get muted() { return !enabled(); },
    toggle() { site()?.toggle(); return !enabled(); },
    /** Toczenie: speed 0..1 (0 = cisza). Wołane co klatkę; płynne przejścia przez setTargetAtTime. */
    rolling(speed, onRotor = false) {
      const s = speed > 0 && ready() ? Math.min(1, speed) : 0;
      if (!roll || (s === 0 && level === 0)) return;       // cisza już ustawiona
      level = s;
      const t = ctx.currentTime;
      const { rollMin, rollMax } = CONFIG.audio;
      roll.bp.frequency.setTargetAtTime(rollMin + (rollMax - rollMin) * s * (onRotor ? 0.7 : 1), t, 0.05);
      roll.g.gain.setTargetAtTime(s > 0.01 ? 0.08 + 0.5 * s : 0, t, 0.06);
    },
    /** Stuknięcie o romb / przegródkę; v 0..1 = siła uderzenia. */
    click(v = 0.5, metal = false) {
      if (!ready()) return;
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
      if (!ready()) return;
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
    /** Kontekst zostaje (jest wspólny), znikają tylko warstwy koła. */
    dispose() {
      disposed = true;
      off?.();
      roll?.src.stop(); master?.disconnect();
      ctx = null; roll = null;
    },
  };
}
