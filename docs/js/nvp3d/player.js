/* Drezdenko kontra Chybice – SEKWENCER, część 2: odtwarzanie kolejki zdarzeń na jednej osi czasu GSAP.
   Każdy spin (bazowy albo darmowy) = jedna główna oś czasu (master) z etykietami faz („reels”, „wilds”, „battle”…).
   Prezenter (2D albo 3D) dostarcza dla typów zdarzeń funkcje, które BUDUJĄ pod-osie czasu; tu tylko je składamy.
   - turbo: master.timeScale(3) – wszystko ~3× szybciej (prezenter może też podać krótszą wersję, np. walki)
   - pominięcie (tap/spacja): bieżąca faza skacze na koniec (stan końcowy, bez urwanych efektów),
     przy wielkiej wygranej – od razu końcowa kwota */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';

export const TURBO = 3;

export class Player {
  /**
   * handlers: { [typ zdarzenia]: (ev, ctx) => gsap.core.Timeline | null }
   * ctx: { turbo, reduced, index, events } – prezenter może na tej podstawie skrócić animację
   */
  constructor(handlers, { turbo = false, reduced = false, onPhase = null } = {}) {
    this.handlers = handlers;
    this.turbo = turbo;
    this.reduced = reduced;
    this.onPhase = onPhase;
    this.master = null;
    this.labels = [];
    this.seeking = false;
  }
  setTurbo(on) { this.turbo = !!on; if (this.master) this.master.timeScale(this.turbo ? TURBO : 1); }
  /** Buduje oś czasu spinu z listy zdarzeń. Zwraca master (jeszcze wstrzymany). */
  build(events) {
    const master = gsap.timeline({ paused: true });
    this.labels = [];
    events.forEach((ev, i) => {
      const h = this.handlers[ev.type];
      const label = `${ev.type}#${i}`;
      master.addLabel(label);
      this.labels.push({ label, type: ev.type, time: master.duration() });
      master.call(() => this.onPhase?.(ev, i));
      const sub = h ? h(ev, { turbo: this.turbo, reduced: this.reduced, index: i, events, seeking: () => this.seeking }) : null;
      if (sub) {
        const at = master.duration();
        master.add(sub, at);
        // etykiety „stop…” w środku fazy (np. końcowa kwota wielkiej wygranej) – dodatkowe miejsca, w których ląduje pominięcie
        Object.entries(sub.labels || {}).filter(([n]) => n.startsWith('stop')).sort((a, b) => a[1] - b[1]).forEach(([n, lt]) => {
          const l = `${label}:${n}`;
          master.addLabel(l, at + lt);
          this.labels.push({ label: l, type: ev.type, time: at + lt });
        });
      }
    });
    // oś o zerowej długości nie kończy się w GSAP (brak onComplete) – minimalny odstęp, żeby play() zawsze się zakończył
    if (master.duration() < 0.02) master.to({}, { duration: 0.02 });
    master.addLabel('end');
    master.timeScale(this.turbo ? TURBO : 1);
    return master;
  }
  /** Odtwarza zdarzenia; obietnica kończy się po ostatniej fazie (także po pominięciu). */
  play(events) {
    this.stop();
    const master = (this.master = this.build(events));
    return new Promise((res) => {
      this._res = res;
      master.eventCallback('onComplete', () => { if (this.master === master) { this.master = null; this._res = null; } res(); });
      master.play(0);
    });
  }
  /** Nazwa fazy, która właśnie trwa. */
  current() {
    if (!this.master) return null;
    const t = this.master.time();
    let cur = null;
    for (const l of this.labels) if (this.master.labels[l.label] <= t + 1e-6) cur = l;
    return cur;
  }
  /** Pominięcie: skok na koniec bieżącej fazy. all = do końca całego spinu. */
  skip(all = false) {
    const m = this.master;
    if (!m) return;
    if (all) { this.seeking = true; try { m.progress(1); } finally { this.seeking = false; } return; }
    const t = m.time();
    const next = this.labels.map((l) => m.labels[l.label]).find((lt) => lt > t + 1e-6);
    // false = wywołaj po drodze .call() – stan końcowy fazy jest kompletny; seeking = true mówi prezenterowi,
    // żeby nie odpalał po drodze jednorazowych efektów (dźwięki, wybuchy), tylko ustawiał stan
    this.seeking = true;
    try { m.seek(next ?? m.duration(), false); } finally { this.seeking = false; }
  }
  /** Przerwanie (np. wyjście z gry): oś czasu znika, a obietnica play() się kończy – kod czekający na nią nie wisi. */
  stop() { const res = this._res; this._res = null; if (this.master) { this.master.kill(); this.master = null; } res?.(); }
}
