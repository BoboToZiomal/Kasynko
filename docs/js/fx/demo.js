/* Diabełskie Kasyno – silnik efektów: PANEL DEMO (tylko localhost + ?fx-demo=1; ładuje go fx-loader.js, na produkcji
   nie jest nawet pobierany). Każdy efekt i każdy próg wielkiej wygranej da się odpalić przyciskiem; kwoty są
   przykładowe i niczego nie zmieniają na koncie (nie ma tu żadnych zapytań do serwera). */

const BET = 1000;                                    // przykładowa stawka: 10,00 ŻK (grosze)
const WINS = [
  ['Przegrana (0×)', 0], ['Zwrot stawki (1×)', 1], ['Wygrana 1,5×', 1.5], ['Wygrana 3×', 3], ['Wygrana 8×', 8],
  ['Duża 22×', 22], ['Mega 64×', 64], ['Epicka 180×', 180], ['Diabelska 750×', 750], ['MAX 10 000×', 10000],
];

export async function mount() {
  if (document.getElementById('fx-demo')) return;
  // ten sam egzemplarz modułu co w grach (adres z wersją z fx-loader.js) – sprzątanie przy zmianie strony działa wspólnie
  const E = await FX.load();
  const box = document.createElement('div');
  box.id = 'fx-demo';
  box.className = 'fx-demo';
  const btn = (id, label) => `<button type="button" data-a="${id}">${label}</button>`;
  box.innerHTML = `<div class="fx-demo-head"><b>Efekty – demo</b><button type="button" data-a="hide" title="Zwiń">–</button></div>
    <div class="fx-demo-body">
      <div class="fx-demo-row" id="fx-demo-lvl">${['full', 'lite', 'off'].map((l) => `<button type="button" data-l="${l}">${{ full: 'Pełne', lite: 'Lekkie', off: 'Wył.' }[l]}</button>`).join('')}
        <label><input type="checkbox" id="fx-demo-turbo"> Turbo</label></div>
      <div class="fx-demo-sub">Wygrane (stawka 10 ŻK)</div>
      <div class="fx-demo-row">${WINS.map(([l], i) => btn('w' + i, l)).join('')}</div>
      <div class="fx-demo-sub">Efekty</div>
      <div class="fx-demo-row">${btn('rain', 'Deszcz monet')}${btn('fw', 'Fajerwerki')}${btn('boom', 'Wybuch')}${btn('boom2', 'Duży wybuch')}${btn('sparks', 'Iskry')}
        ${btn('shake', 'Wstrząs')}${btn('flash', 'Błysk')}${btn('conf', 'Konfetti')}${btn('count', 'Licznik')}${btn('clear', 'Wyczyść')}</div>
      <div class="fx-demo-row">${btn('bal', 'Żetony do salda')}${btn('bal50', 'Do salda 50×')}${btn('vip', 'Awans VIP')}</div>
      <div class="fx-demo-count">Licznik: <span id="fx-demo-cnt">0,00</span> ŻK</div>
      <pre class="fx-demo-stats" id="fx-demo-stats"></pre>
    </div>`;
  document.body.appendChild(box);
  const q = (s) => box.querySelector(s);
  const paint = () => {
    box.querySelectorAll('[data-l]').forEach((b) => b.classList.toggle('on', b.dataset.l === FX.level()));
    q('#fx-demo-turbo').checked = FX.turbo();
  };
  paint();
  box.querySelectorAll('[data-l]').forEach((b) => { b.onclick = () => { FX.setLevel(b.dataset.l); paint(); }; });
  q('#fx-demo-turbo').onchange = (e) => { FX.setTurbo(e.target.checked); paint(); };
  const mid = () => [innerWidth / 2, innerHeight * 0.55];
  const A = {
    hide: () => box.classList.toggle('min'),
    rain: () => E.coinRain({ amount: 80, duration: 2.5 }),
    fw: () => E.fireworks({ bursts: 6 }),
    boom: () => { const [x, y] = mid(); E.explosion(x, y, { size: 1 }); },
    boom2: () => { const [x, y] = mid(); E.explosion(x, y, { size: 2 }); },
    sparks: () => { const [x, y] = mid(); E.sparks(x, y, { n: 40 }); },
    shake: () => E.shake(1.5, { el: document.querySelector('#view') }),
    flash: () => E.flash('#ffd23d', 0.4),
    conf: () => E.confetti({ n: 160 }),
    count: () => E.counter(q('#fx-demo-cnt'), 0, 123456, { duration: 2 }),
    clear: () => E.clear(),
    bal: () => FX.toBalance({ from: document.querySelector('#view .game-stage'), amount: 5000, n: 8 }),
    bal50: () => FX.toBalance({ from: document.querySelector('#view .game-stage'), payout: 50000, bet: 1000 }),
    vip: () => FX.vipUp({ level: 'Diablik', index: 1, bonusMult: 1.5, next: 'Czart', nextBonusMult: 2 }),
  };
  WINS.forEach(([, x], i) => { A['w' + i] = () => E.win({ payout: Math.round(BET * x), bet: BET, capped: x >= 10000 }).then((t) => console.info('[fx-demo] próg:', t)); });
  box.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a && A[a]) A[a](); });
  setInterval(() => { const s = E.stats(); q('#fx-demo-stats').textContent = s ? JSON.stringify(s) : 'nakładka: jeszcze nieużyta'; }, 500);
  window.__fx = E;                                   // do testów automatycznych (tylko tryb demo na localhost)
}
