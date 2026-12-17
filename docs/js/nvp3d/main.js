/* Drezdenko kontra Chybice – punkt wejścia modułów premium (ładowany przez nvp3d-loader.js).
   Sekwencer (wynik z serwera → zdarzenia → oś czasu) i regulator jakości. Scena 3D z bębnami WebGL
   ładuje się osobno (scene.js przez NvP3D.loadScene), żeby gra była grywalna zanim się wczyta. */
export * as events from './events.js';
export { Player, TURBO } from './player.js';
export { QualityGovernor, LEVELS } from './quality.js';
export { gsap } from '../../vendor/gsap/gsap.esm.min.js';
