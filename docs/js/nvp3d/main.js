/* Drezdenko kontra Chybice – punkt wejścia modułów premium (ładowany przez nvp3d-loader.js).
   Etap 0: sekwencer (wynik z serwera → zdarzenia → oś czasu) i regulator jakości.
   Kolejne etapy dołożą tu scenę three.js (postacie, bębny w WebGL, efekty). */
export * as events from './events.js';
export { Player, TURBO } from './player.js';
export { QualityGovernor, LEVELS } from './quality.js';
export { gsap } from '../../vendor/gsap/gsap.esm.min.js';
