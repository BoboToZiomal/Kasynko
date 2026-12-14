/* Diabełskie Kasyno – ruletka 3D: wszystkie parametry w jednym miejscu.
   Wymiary koła (promienie, wysokości) są w physics.js, bo fizyka kulki liczy zderzenia z tą samą bryłą. */

/** Europejskie koło: kolejność numerów zgodnie z ruchem wskazówek zegara (patrząc z góry). */
export const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const colorOf = (n) => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');

export const CONFIG = {
  // ── czasy ──
  spinMs: 7200,              // domyślna długość losowania (od rzutu do zatrzymania kulki)
  reducedSpinMs: 2600,       // przy prefers-reduced-motion: krótsza animacja
  cameraBackMs: 2600,        // po wyniku: ile kamera trzyma zbliżenie, zanim wróci do widoku całego koła
  idleOmega: 0.5,            // obrót wirnika w spoczynku [rad/s] (w trakcie losowania – physics.OMEGA)

  // ── kamera ──
  fov: 30,
  idle: { elev: 50, azim: -12, dist: 3.55 },        // widok całego koła: wysokość [°], obrót [°]; odległość dobiera framePad
  close: { elev: 58, dist: 2.5, follow: 0.42 },    // zbliżenie: odległość względem idle.dist (2.5/3.55 ≈ 70%); follow – jak mocno kadr idzie za kulką
  portraitElev: 30,         // o ile stopni wyżej kamera na wąskim ekranie w pionie (koło okrąglejsze, wypełnia szerokość)
  framePad: 0.94,           // jaką część kontenera zajmuje koło w widoku ogólnym (kamera sama dobiera odległość)
  framePadPortrait: 0.92,   // to samo na ekranie w pionie (aspect < 1): koło na ~92% szerokości
  camDamp: 2.4,              // szybkość wygładzania ruchu kamery (większa = szybciej)

  // ── jakość ──
  maxPixelRatio: 2,
  shadowMap: { desktop: 2048, mobile: 1024 },
  sparks: { desktop: 160, mobile: 70 },

  // ── kolory i materiały ──
  colors: {
    wood: '#4a1509',          // lakierowany mahoń misy
    woodDark: '#240805',
    track: '#5e1d0c',         // tor kulki
    apron: '#2a0b06',         // pochyłość z diamentami
    cone: '#5a1a0b',          // kopuła wirnika (fornir)
    gold: '#e7b65a',
    pocket: { red: '#a8132e', black: '#121214', green: '#0c7a3f' },
    band: { red: '#b5142f', black: '#141416', green: '#0e8a47' },
    numeral: '#f6eedb',
    ball: '#f3ead6',          // kość słoniowa
    devil: '#b3121f',
    devilEyes: '#ffb21a',
    felt: '#33070d',          // bordowy filc stołu
    devilCape: '#1c0408',
    devilCapeInner: '#5c0a14',  // wewnętrzna strona peleryny
  },
  gold: { roughness: 0.2, metalness: 1 },
  wood: { roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.28, envMapIntensity: 0.4, discEnvMapIntensity: 0.16, discClearcoatRoughness: 0.55 },  // lakier: im większe clearcoatRoughness, tym bardziej rozmyte odbicia
  contactShadow: 0.8,        // siła miękkiego cienia pod kołem (0–1)

  // ── piekielny ogień ──
  fire: {
    lights: [                                        // światła wokół stołu: kolor, kąt [°], wysokość, odległość, moc
      { color: '#ff4a12', angle: -40, h: 0.35, d: 1.55, power: 4.4 },
      { color: '#ff7a1a', angle: 150, h: 0.25, d: 1.6, power: 3.6 },
      { color: '#d1101e', angle: 60, h: 0.45, d: 1.7, power: 3 },
    ],
    flicker: 0.35,           // siła migotania (0 = stałe światło)
  },
  devil: { scale: 1.6, eyeIdle: 1.2, eyeSpin: 5, headTurn: 7, headMax: 1.2 },  // wielkość figurki, jasność oczu (spoczynek / losowanie), szybkość i zakres obrotu głowy [rad]

  // ── dźwięk ──
  audio: { volume: 0.55, rollMin: 140, rollMax: 900 },  // głośność, wysokość toczenia [Hz] przy małej i dużej prędkości

  /** Opcjonalna dekoracja .glb (np. posąg diabła obok stołu). Brak pliku = scena działa bez niej. */
  decoration: null,          // np. { url: 'models/diabel.glb', position: [1.6, -0.13, -0.6], scale: 0.6, rotationY: -0.6 }
};
