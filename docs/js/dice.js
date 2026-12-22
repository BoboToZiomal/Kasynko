/* Diabełskie Kasyno – Kości. */
'use strict';

(() => {
  const { I, api, toast, amt, $, $$, route, onLeave, setUser, requireLogin } = App;
  const { store, betField, wireBet, gameFooter, pushRecent } = Games;

  // ───────────────────────── KOŚCI ─────────────────────────
  function diceParams(target, mode) {
    const t = Math.round(target * 100) / 100;
    const winning = mode === 'under' ? Math.round(t * 100) : 9999 - Math.round(t * 100);
    const chance = winning / 100;
    const multiplier = Math.floor((99 / chance) * 10000) / 10000;
    return { target: t, chance, multiplier };
  }

  route('dice', (view) => {
    let mode = store.get('dice.mode', 'over');
    let target = store.get('dice.target', 50.5);
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('d-bet', 'dice')}
          <div class="field" style="margin:0"><label>Zakład na</label>
            <div class="seg" id="d-mode"><button data-m="under">Poniżej</button><button data-m="over">Powyżej</button></div></div>
          <div class="profit-line"><span>Wygrana przy trafieniu</span><span id="d-profit"></span></div>
          <button class="btn btn-green btn-lg btn-block" id="d-roll">${I.dice}Rzuć</button>
          <label class="check"><input type="checkbox" id="d-fast"> Szybkie animacje</label>
          <p class="dim" style="font-size:13px;margin:0">Serwer losuje liczbę od 0,00 do 99,99. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="d-stage">
          <div class="recent-results"></div>
          <div class="dice-stage">
            <div>
              <div class="dice-track">
                <div class="dice-rail" id="d-rail">
                  <div class="seg-l"></div><div class="seg-r"></div>
                  <div class="dice-handle" id="d-handle"></div>
                  <div class="dice-marker hidden" id="d-marker"><div class="die"><span id="d-roll-val">0</span></div></div>
                  <input type="range" id="d-range" min="2" max="98" step="0.5" aria-label="Próg">
                </div>
              </div>
              <div class="dice-labels"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
              <div class="dice-read" id="d-read" aria-live="polite"><span class="dr-val">–</span><span class="dr-tag"></span></div>
            </div>
            <div class="dice-stats">
              <div class="field" style="margin:0"><label for="d-mult">Mnożnik</label><div class="input-wrap"><input class="input" id="d-mult" type="number" step="0.0001" min="1.0102" max="49.5"><span class="suffix muted" style="font-weight:700">×</span></div></div>
              <div class="field" style="margin:0"><label id="d-tlabel" for="d-target">Próg</label><input class="input" id="d-target" type="number" step="0.01" min="2" max="98"></div>
              <div class="field" style="margin:0"><label for="d-chance">Szansa wygranej</label><div class="input-wrap"><input class="input" id="d-chance" type="number" step="0.01" min="1" max="98"><span class="suffix muted" style="font-weight:700">%</span></div></div>
            </div>
          </div>
        </div>
      </div>
      ${gameFooter('Kości', 'dice')}`;

    const getBet = wireBet(view, 'd-bet', 'dice');
    const range = $('#d-range'), mult = $('#d-mult'), tIn = $('#d-target'), cIn = $('#d-chance');
    const clampT = (t) => Math.min(98, Math.max(2, Math.round(t * 100) / 100));

    function sync(skip) {
      target = clampT(target);
      const p = diceParams(target, mode);
      store.set('dice.mode', mode); store.set('dice.target', target);
      if (skip !== 'range') range.value = target;
      if (skip !== 'target') tIn.value = p.target.toFixed(2);
      if (skip !== 'mult') mult.value = p.multiplier.toFixed(4);
      if (skip !== 'chance') cIn.value = p.chance.toFixed(2);
      $('#d-tlabel').textContent = mode === 'under' ? 'Rzut poniżej' : 'Rzut powyżej';
      const pct = target;
      const green = 'var(--green)', red = 'var(--red)';
      $('.seg-l').style.cssText = `width:${pct}%;background:${mode === 'under' ? green : red}`;
      $('.seg-r').style.cssText = `width:${100 - pct}%;background:${mode === 'under' ? red : green}`;
      $('#d-handle').style.left = pct + '%';
      $$('#d-mode button').forEach((b) => b.classList.toggle('active', b.dataset.m === mode));
      $('#d-profit').innerHTML = amt(Math.floor(getBet() * p.multiplier));
    }
    range.oninput = () => { target = +range.value; sync('range'); };
    tIn.oninput = () => { if (tIn.value !== '') { target = +tIn.value; sync('target'); } };
    cIn.oninput = () => {
      const c = +cIn.value;
      if (!c) return;
      target = mode === 'under' ? c : 99.99 - c;
      sync('chance');
    };
    mult.oninput = () => {
      const m = +mult.value;
      if (!m || m <= 1) return;
      const c = 99 / m;
      target = mode === 'under' ? c : 99.99 - c;
      sync('mult');
    };
    [tIn, cIn, mult].forEach((el) => (el.onblur = () => sync()));
    $$('#d-mode button').forEach((b) => (b.onclick = () => {
      if (b.dataset.m === mode) return;
      mode = b.dataset.m;
      target = 100 - target; // odwrócenie zachowuje szansę
      sync();
    }));
    $('#d-bet').addEventListener('input', () => sync());
    sync();

    // szybkie animacje: własny przełącznik gry, a dopóki gracz go nie ruszy – ustawienie z profilu
    const fastEl = $('#d-fast');
    fastEl.checked = typeof FX !== 'undefined' ? FX.fast('dk.dice.fast') : store.get('dice.fast', false);
    fastEl.onchange = () => store.set('dice.fast', fastEl.checked);
    // oprawa rzutu (js/fx/games/dice.js, GSAP); bez niej – dotychczasowa animacja CSS
    let pres = null;
    const presReady = typeof FX !== 'undefined' ? FX.game('dice').then((m) => {
      if (m && $('#d-stage')) pres = m.createDice({ stage: $('#d-stage'), rail: $('#d-rail'), marker: $('#d-marker'), val: $('#d-roll-val'), read: $('#d-read') });
    }) : Promise.resolve();
    onLeave(() => pres?.reset());

    const btn = $('#d-roll');
    let busy = false;
    btn.onclick = async () => {
      if (busy || !requireLogin()) return;
      busy = true; btn.disabled = true;
      try {
        Sound.play('dice');
        const r = await api('/games/dice/roll', { amount: getBet() / 100, target, mode });
        await presReady;
        if (pres) {
          // wynik z serwera → przelot kostki → saldo i historia po wylądowaniu → efekty wygranej
          await pres.roll(r, { mode, target });
          if (!btn.isConnected) { setUser(r.user); return; }   // wyjście w trakcie rzutu
          setUser(r.user);
          pushRecent($('#d-stage'), r.roll.toFixed(2).replace('.', ','), r.payout > r.bet);
          pres.celebrate(r);
          return;
        }
        Sound.later(1050, r.won ? 'win' : 'lose');
        const m = $('#d-marker'), val = $('#d-roll-val');
        const from = parseFloat(val.textContent.replace(',', '.')) || 50;
        m.classList.remove('hidden', 'win', 'lose');
        m.style.left = r.roll + '%';
        // liczba „jedzie” razem ze znacznikiem; kolor wyniku, saldo i historia – dopiero gdy znacznik dojedzie
        const t0 = performance.now(), DUR = 1150;
        const roll = (ts) => {
          if (!val.isConnected) return;
          const f = Math.min(1, (ts - t0) / DUR), e = 1 - Math.pow(1 - f, 3);
          val.textContent = (from + (r.roll - from) * e).toFixed(2).replace('.', ',');
          if (f < 1) requestAnimationFrame(roll);
        };
        requestAnimationFrame(roll);
        await new Promise((res) => setTimeout(res, DUR - 100));
        m.classList.add(r.won ? 'win' : 'lose');
        val.textContent = r.roll.toFixed(2).replace('.', ',');
        setUser(r.user);
        pushRecent($('#d-stage'), r.roll.toFixed(2).replace('.', ','), r.won);
      } catch (e) {
        toast(e.message, 'err');
      } finally {
        setTimeout(() => { busy = false; btn.disabled = false; }, 300);
      }
    };
  });
})();
