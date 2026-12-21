/* Piekielny Wyścig – prosta wersja 2D (bez WebGL albo przy „ogranicz ruch”). Ten sam przebieg co w 3D:
   położenia z sim.js (anim + order z serwera), więc kolejność na żywo i meta zgadzają się z wersją 3D.
   Bez ruchów kamery, cząsteczek i migania – cały tor widoczny naraz, konie to żetony w barwach stajni.
   API jak createRaceScene: { setRound, frame(roundMs, dt), info(roundMs), resize(w, h), dispose() }. */
import { createRace, RACE } from './sim.js';

const BET = 20000, GATES = 3000, RACE_MS = 16000;
const RACE_START = BET + GATES, PODIUM_START = RACE_START + RACE_MS;
const SILK = { 1: '#d01830', 2: '#ff7a1a', 3: '#9a4a22', 4: '#4fd13a', 5: '#3aa0ff', 6: '#e2b01a' };
const NAME = { 1: 'Kościogrzmot', 2: 'Popielec', 3: 'Łańcuchowy', 4: 'Zaraza', 5: 'Mróz z Dna', 6: 'Trzynoga' };

export function createFlatRace(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 300, H = 160, dpr = 1, race = null, key = '';

  function setRound({ roundId, anim, order } = {}) {
    const k = `${roundId}:${anim || ''}:${(order || []).join('')}`;
    if (k === key) return;
    key = k;
    race = anim && Array.isArray(order) && order.length === 6 ? createRace(anim, order) : null;
  }
  const stateAt = (roundMs) => (race && roundMs >= RACE_START ? race.at(Math.min(RACE_MS, roundMs - RACE_START)) : null);

  function token(x, y, r, h, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = SILK[h]; ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.16); ctx.strokeStyle = '#f3e6cf'; ctx.stroke();
    ctx.fillStyle = h === 6 || h === 4 ? '#1a0a06' : '#fff';
    ctx.font = `800 ${Math.round(r * 1.1)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(h), x, y + 1);
    ctx.globalAlpha = 1;
  }

  function frame(roundMs) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2a0a0a'); g.addColorStop(1, '#120404');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    if (race && roundMs >= PODIUM_START) {           // podium: trzy pierwsze konie na stopniach
      const cx = W / 2, base = H * 0.86, step = Math.min(W / 4.2, 120), r = Math.min(H * 0.11, 26);
      [[1, 0, 0.42], [0, -1, 0.3], [2, 1, 0.2]].forEach(([k, dx, hh]) => {
        const x = cx + dx * step, top = base - H * hh;
        ctx.fillStyle = k === 0 ? '#7a1a12' : '#4a120d';
        ctx.fillRect(x - step * 0.45, top, step * 0.9, base - top);
        ctx.fillStyle = '#ffd54a'; ctx.font = `800 ${Math.round(r * 0.9)}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`${k + 1}.`, x, top + (base - top) / 2);
        const h = race.order[k];
        token(x, top - r - 6, r, h);
        ctx.fillStyle = '#f3e6cf'; ctx.font = `700 ${Math.round(r * 0.55)}px system-ui, sans-serif`;
        ctx.fillText(NAME[h], x, top - r * 2 - 16);
      });
      return;
    }

    const padL = Math.max(26, W * 0.06), padR = Math.max(18, W * 0.05), top = Math.max(H * 0.1, 46), laneH = (H - top - Math.max(8, H * 0.04)) / 6;
    const xOf = (m) => padL + (Math.max(-2, m) / RACE.D) * (W - padL - padR);
    // tory
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#3a1a10' : '#432014';
      ctx.fillRect(0, top + i * laneH, W, laneH);
    }
    // linia startu i mety
    ctx.fillStyle = '#ffffff30'; ctx.fillRect(xOf(0) - 1, top, 2, laneH * 6);
    const fx = xOf(RACE.D);
    for (let y = top, j = 0; y < top + laneH * 6; y += 6, j++) { ctx.fillStyle = j % 2 ? '#fff' : '#111'; ctx.fillRect(fx - 3, y, 6, 6); }
    ctx.fillStyle = '#ffd54a'; ctx.font = `700 ${Math.round(Math.min(12, H * 0.07))}px system-ui, sans-serif`;
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('META', fx - 6, top - 3);

    const st = stateAt(roundMs);
    const r = Math.min(laneH * 0.38, 14);
    for (let h = 1; h <= 6; h++) {
      const y = top + (h - 0.5) * laneH;
      const p = st ? st.horses[h - 1] : null;
      token(xOf(p ? p.x : -1.2), y, r, h, p && p.finished ? 0.85 : 1);
    }
    // bramki zamknięte przed startem
    if (!st || roundMs < RACE_START + 300) {
      ctx.fillStyle = '#c0142f';
      for (let i = 0; i <= 6; i++) ctx.fillRect(xOf(0.3), top + i * laneH - 1, 4, 2);
      ctx.fillRect(xOf(0.3), top, 3, laneH * 6);
    }
  }

  function info(roundMs) {
    const st = stateAt(roundMs);
    if (!st) return { ranks: null, finished: [] };
    return { ranks: st.ranks, finished: st.ranks.filter((h) => st.horses[h - 1].finished), rate: st.rate };
  }
  function resize(w, h) {
    W = Math.max(1, w); H = Math.max(1, h);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  function dispose() { race = null; }
  return { setRound, frame, info, resize, dispose, get race() { return race; } };
}
