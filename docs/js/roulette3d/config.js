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
  idleOmega: 0.5,            // obrót wirnika w spoczynku [rad/s] (w trakcie losowania – physics.OMEGA)

  // ── kamera ──
  fov: 30,
  idle: { elev: 50, azim: -12, dist: 3.55 },        // widok całego koła: wysokość [°], obrót [°]; odległość dobiera framePad
  portraitElev: 30,         // o ile stopni wyżej kamera na wąskim ekranie w pionie (koło okrąglejsze, wypełnia szerokość)
  framePad: 0.94,           // jaką część kontenera zajmuje koło w widoku ogólnym (kamera sama dobiera odległość)
  framePadPortrait: 0.92,   // to samo na ekranie w pionie (aspect < 1): koło na ~92% szerokości

  // ── jakość ──
  maxPixelRatio: 2,
  shadowMap: { desktop: 2048, mobile: 1024 },
  sparks: { desktop: 160, mobile: 70 },

  // ── kolory i materiały ──
  colors: {
    wood: '#692211',          // lakierowany mahoń misy
    woodDark: '#240805',
    track: '#5e1d0c',         // tor kulki
    apron: '#2a0b06',         // pochyłość z diamentami
    cone: '#66200d',          // kopuła wirnika (fornir)
    gold: '#e7b65a',
    pocket: { red: '#a8132e', black: '#121214', green: '#0c7a3f' },
    band: { red: '#b5142f', black: '#141416', green: '#0e8a47' },
    numeral: '#f6eedb',
    ball: '#f3ead6',          // kość słoniowa
    devil: '#b3121f',
    devilEyes: '#ffb21a',
    felt: '#310813',          // bordowy filc stołu
    devilCape: '#1c0408',
    devilCapeInner: '#5c0a14',  // wewnętrzna strona peleryny
  },
  gold: { roughness: 0.2, metalness: 1 },
  wood: { roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.19, envMapIntensity: 0.31, discEnvMapIntensity: 0.16, discClearcoatRoughness: 0.36 },  // lakier: im większe clearcoatRoughness, tym bardziej rozmyte odbicia
  contactShadow: 0.8,        // siła miękkiego cienia pod kołem (0–1)

  // ── piekielny ogień ──
  fire: {
    lights: [                                        // światła wokół stołu: kolor, kąt [°], wysokość, odległość, moc
      { color: '#ff4a12', angle: -40, h: 0.35, d: 1.55, power: 3.1 },
      { color: '#ff7a1a', angle: 150, h: 0.25, d: 1.6, power: 2.85 },
      { color: '#d1101e', angle: 60, h: 0.45, d: 1.7, power: 2.3 },
    ],                                               // migotanie: ANIM_CONFIG.idle.flicker
  },
  devil: { scale: 1.72, eyeIdle: 1.2, headMax: 1.2 },  // wielkość figurki, jasność oczu w spoczynku, zakres obrotu głowy [rad]

  // ── dźwięk ──
  audio: { volume: 0.55, rollMin: 140, rollMax: 900 },  // głośność, wysokość toczenia [Hz] przy małej i dużej prędkości

  /** Opcjonalna dekoracja .glb (np. posąg diabła obok stołu). Brak pliku = scena działa bez niej. */
  decoration: null,          // np. { url: 'models/diabel.glb', position: [1.6, -0.13, -0.6], scale: 0.6, rotationY: -0.6 }
};

/**
 * Wszystkie czasy [s] i easingi animacji (GSAP). Losowanie ma fazy z etykietami na osi czasu:
 *   start    – klik „Zakręć” (gra woła roulette.begin()) albo start spin()
 *   spin     – rzut kulki (koniec wyjścia z kieszeni)
 *   slowdown – kulka zwalnia na torze: slowdown.lead s przed zejściem z toru (czas z symulacji, nie na sztywno)
 *   drop     – kulka schodzi z toru; każde odbicie = „kick” kamery i iskry
 *   result   – kulka spoczęła w kieszeni
 * Easingi to nazwy GSAP (https://gsap.com/docs/v3/Eases), np. 'power3.inOut', 'back.out(1.7)'.
 */
export const ANIM_CONFIG = {
  start: {
    press: { scale: 0.95, down: 0.08, up: 0.45, ease: 'back.out(3)' },   // przycisk „Zakręć”: wciśnięcie i powrót
    fadeOut: { dur: 0.3, y: 10, ease: 'power2.in' },                     // poprzedni wynik znika w dół
    idleOff: { dur: 0.5, ease: 'power2.out' },                           // pętle idle wygasają na czas losowania
  },
  spin: {
    cam: { dur: 1.6, ease: 'power3.inOut', zoom: 0.975, elev: -5 },        // najazd: łagodny najazd i obniżenie kamery
    eyes: { dur: 0.6, ease: 'power2.out', to: 5 },                        // oczy diabełka rozbłyskują
    fire: { dur: 1.6, ease: 'sine.inOut', to: 1.45 },                     // ogień jaśnieje (mnożnik mocy)
  },
  slowdown: {
    lead: 2.4,                                                             // ile sekund przed zejściem kulki z toru
    arc: { dur: 4, ease: 'sine.inOut', deg: 16 },                          // powolny dryf kamery po łuku wokół koła
  },
  head: { dur: 0.55, ease: 'power3' },                                     // głowa diabełka goni kulkę (gsap.quickTo)
  drop: {
    kick: { px: 0.9, dur: 0.42, ease: 'elastic.out(1, 0.35)', minGap: 0.1, minSpeed: 0.3 },   // „kick” kamery przy odbiciu
    sparks: 9,                                                             // iskry w miejscu odbicia
  },
  result: {
    cam: { delay: 0.5, dur: 1.2, ease: 'power2.inOut' },                   // powrót do widoku ogólnego
    eyes: { dur: 1.2, ease: 'power2.inOut' },
    fire: { dur: 1.4, ease: 'sine.inOut' },
    pop: { dur: 0.55, ease: 'back.out(1.7)' },                             // znaczek wyniku wskakuje
    pulse: { dur: 0.28, ease: 'sine.inOut', brightness: 1.7 },            // pole wyniku na planszy pulsuje raz
    history: { dur: 0.5, ease: 'power3.out', from: -28 },                  // nowe kółko w historii wsuwa się z lewej [px]
    // ujęcie na wylosowaną liczbę: delay – po ilu s od spoczęcia kulki, in – najazd, hold – ile trzyma kieszeń w kadrze
    // (kamera jedzie razem z kołem), back – powrót do widoku ogólnego; elev – wysokość kamery [°]; size – połowa
    // wysokości kadru w promieniach koła (mniej = ciaśniej); azOff – obrót względem kieszeni [°]; out_ – przesunięcie
    // środka kadru na zewnątrz (kulka + numer)
    shot: { delay: 0.35, in: 1.4, hold: 2.2, back: 1.3, ease: 'sine.inOut', elev: 64, size: 0.255, azOff: 0, out_: 0.03 },
    glow: { in: 0.25, hold: 1.5, out: 0.6, ease: 'sine.inOut', opacity: 0.39 },   // złota poświata kieszeni (przy ujęciu: na czas zbliżenia)
    zero: { jump: 0.03, tilt: 0.32, dur: 0.22, fire: 2.6, fireDur: 0.35 },        // na zero: śmiech diabełka i buchnięcie ognia
    idleOn: { delay: 0.8, dur: 1, ease: 'power2.inOut' },                  // pętle idle wracają
  },
  idle: {
    breathe: { amp: 0.015, dur: 1.9, ease: 'sine.inOut' },                 // oddech: skala tułowia ±1,5%
    blink: { min: 2.5, max: 6, dur: 0.07, ease: 'power2.in' },             // mrugnięcie co 2,5–6 s
    flicker: 0.35,                                                         // migotanie ognia (0 = stałe)
  },
  reduced: { fade: 0.35 },                                                 // prefers-reduced-motion: wynik tylko fade, bez ruchów kamery
  camera: { fitPadNarrow: 0.97, follow: 0.065, followLag: 0.85 },      // telefon: całe koło w kadrze w każdej fazie; komputer: lekkie podążanie za kulką, wygładzone (followLag – stała czasu w s)
};
