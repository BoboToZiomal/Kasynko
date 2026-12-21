/* Piekielny Wyścig – sześć koni: wygląd (kości, grzywa, dżokej) i barwy stajni (te same w kartach UI i na derce z numerem).
   Czysty moduł bez three.js – kolory jako liczby 0xRRGGBB; silk to barwa stajni w CSS. */
export const VARIANTS = {
  1: {
    name: 'Kościogrzmot', silk: '#d01830',
    look: { bone: 0xf2e6c9, emissive: 0x160904, eyes: 0xff5a1e, cap: 0xc8102e, hair: { mode: 'fire', color: 0xffffff }, jockey: 'skeleton' },
  },
  2: {
    name: 'Popielec', silk: '#ff7a1a',
    look: { bone: 0x63544e, emissive: 0x301005, rough: 0.95, eyes: 0xff8a1a, cap: 0xff6a00, hair: { mode: 'fire', color: 0xff7a50 }, embers: true, jockey: 'imp' },
  },
  3: {
    name: 'Łańcuchowy', silk: '#9a4a22',
    look: { bone: 0xd9ccb0, emissive: 0x120804, eyes: 0xffb02e, cap: 0x8a3a18, hair: { mode: 'hair', color: 0x8a5a3a }, chains: true, jockey: 'hood' },
  },
  4: {
    name: 'Zaraza', silk: '#4fd13a',
    look: { bone: 0xc6cc9c, emissive: 0x1e5010, eyes: 0x8aff3a, cap: 0x2f9a2a, hair: { mode: 'glow', color: 0x58ff3a }, glow: 0x3dff1a, jockey: 'plague' },
  },
  5: {
    name: 'Mróz z Dna', silk: '#3aa0ff',
    look: { bone: 0xd4ecff, emissive: 0x0c2c52, rough: 0.28, metal: 0.25, eyes: 0x8fe0ff, cap: 0x2a7fff, hair: { mode: 'glow', color: 0x3aa8ff }, glow: 0x2f8cff, jockey: 'ice' },
  },
  6: {
    name: 'Trzynoga', silk: '#e2b01a',
    look: { bone: 0xe8dcbc, emissive: 0x150b04, eyes: 0xffd23a, cap: 0xd4a017, hair: { mode: 'hair', color: 0x8c8272 }, gait: 'tri', goldTooth: true, jockey: 'crutch' },
  },
};
