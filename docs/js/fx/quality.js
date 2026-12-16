/* Diabełskie Kasyno – silnik efektów: automatyczna jakość grafiki (wspólna dla gier 3D i nakładki efektów).
   Mierzy średni FPS w oknie ~1 s; gdy spada poniżej progu – obniża poziom (pixelRatio, cienie, liczba cząsteczek),
   gdy długo jest zapas – ostrożnie podnosi. Czysta logika, bez three.js (testowana w node). */

/** Poziomy od najlepszego. particles = mnożnik liczby monet/iskier. */
export const LEVELS = [
  { id: 'high', pixelRatio: 2, shadows: true, particles: 1, post: true },
  { id: 'medium', pixelRatio: 1.5, shadows: true, particles: 0.6, post: false },
  { id: 'low', pixelRatio: 1, shadows: false, particles: 0.35, post: false },
  { id: 'min', pixelRatio: 0.75, shadows: false, particles: 0.2, post: false },
];

export class QualityGovernor {
  /** target – docelowy FPS (60 PC, 45 telefon); start – indeks poziomu startowego. */
  constructor({ target = 60, start = 0, devicePixelRatio = 1, onChange = null } = {}) {
    this.target = target;
    this.level = start;
    this.dpr = devicePixelRatio;
    this.onChange = onChange;
    this.frames = 0; this.acc = 0; this.good = 0; this.cool = 0;
    this.fps = target;
  }
  get settings() { const l = LEVELS[this.level]; return { ...l, pixelRatio: Math.min(l.pixelRatio, this.dpr) }; }
  /** Wywoływane co klatkę z czasem klatki w sekundach. */
  tick(dt) {
    if (!(dt > 0) || dt > 0.5) return;            // pauza karty / zacięcie – pomijamy
    this.frames++; this.acc += dt;
    if (this.acc < 1) return;
    this.fps = this.frames / this.acc;
    this.frames = 0; this.acc = 0;
    if (this.cool > 0) { this.cool--; return; }  // po zmianie dajemy 2 s na ustabilizowanie
    if (this.fps < this.target * 0.85 && this.level < LEVELS.length - 1) { this.set(this.level + 1); this.good = 0; }
    else if (this.fps > this.target * 0.97) {
      if (++this.good >= 8 && this.level > 0) { this.set(this.level - 1); this.good = 0; }
    } else this.good = 0;
  }
  set(i) { this.level = i; this.cool = 2; this.onChange?.(this.settings, i); }
}
