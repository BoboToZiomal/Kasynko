/* Diabełskie Kasyno – automat Siódemki. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, $, $$, route, onLeave, setUser, showBalance, requireLogin, state } = App;
  const { store, betField, wireBet, gameFooter, resultPop, clearPop, pushRecent, SYM } = Games;

  const SYM_KEYS = Object.keys(SYM);

  const randSym = () => SYM_KEYS[Math.floor(Math.random() * SYM_KEYS.length)];

  route('slots', (view) => {
    const pt = state.config.slotsPaytable;
    const init = [0, 1, 2].map(() => [randSym(), randSym(), randSym()]);
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="seg" id="sl-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${betField('sl-bet', 'slots')}
          <div id="sl-auto" class="hidden" style="display:flex;flex-direction:column;gap:12px">
            <div class="field" style="margin:0"><label for="sl-count">Liczba spinów</label>
              <select class="select" id="sl-count">
                ${[10, 25, 50, 100, 250, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}
              </select></div>
            <div class="field" style="margin:0"><label for="sl-stopwin">Zatrzymaj przy wygranej od <span class="dim">puste = nie</span></label>
              <div class="input-wrap"><input class="input" id="sl-stopwin" type="number" min="0" step="any" placeholder="np. 50"><span class="suffix">${coin()}</span></div></div>
            <div class="field" style="margin:0"><label for="sl-stoplow">Minimalne saldo po odjęciu następnej stawki <span class="dim">puste = nie</span></label>
              <div class="input-wrap"><input class="input" id="sl-stoplow" type="number" min="0" step="any" placeholder="np. 20"><span class="suffix">${coin()}</span></div></div>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="sl-spin">${I.slots}Kręć</button>
          <label class="check"><input type="checkbox" id="sl-fast"> Szybkie kręcenie</label>
          <div class="stat-pill hidden" id="sl-autostat"><span class="muted">Auto</span><span id="sl-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Wygrywa środkowa linia. Trzy takie same symbole lub dwie wiśnie. RTP ≈ 96,6%. W trybie Auto automat kręci sam – możesz go zatrzymać w każdej chwili.</p>
        </div>
        <div class="game-stage" id="sl-stage">
          <div class="recent-results"></div>
          <div class="slots-stage">
            <div class="slot-machine">
              <div class="slot-title">SIÓDEMKI</div>
              <div class="reels" id="reels">
                ${init.map((col) => `<div class="reel"><div class="reel-strip">${col.map((s) => `<div class="sym">${SYM[s]}</div>`).join('')}</div></div>`).join('')}
                <div class="payline"></div>
              </div>
            </div>
            <div class="paytable">${pt.map((p) => `<div><span class="pt-sym">${p.combo.map((s) => (s === 'any' ? '✱' : SYM[s])).join('')}</span><span>${String(p.multiplier).replace('.', ',')}×</span></div>`).join('')}</div>
          </div>
        </div>
      </div>
      ${gameFooter('Siódemki — automat owocowy', 'slots')}`;

    const getBet = wireBet(view, 'sl-bet', 'slots');
    const fast = $('#sl-fast');
    // szybkie kręcenie: własny przełącznik gry, a dopóki gracz go nie ruszy – ustawienie z profilu
    fast.checked = typeof FX !== 'undefined' ? FX.fast('dk.slots.fast') : store.get('slots.fast', false);
    fast.onchange = () => store.set('slots.fast', fast.checked);
    const btn = $('#sl-spin'), stage = $('#sl-stage');
    let spinning = false, mode = 'manual', auto = null, alive = true;
    const timers = [];
    // bębny WebGL (js/fx/games/slots.js); bez WebGL albo przy efektach wyłączonych – bębny CSS jak dotąd
    let GL = null;
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('slots').then((m) => {
      if (!m || !alive || spinning) return;
      GL = m.createSlots({ reels: $('#reels'), grid: init });
      if (!GL) return;
      $('#reels').fxReels = GL;                    // podgląd stanu bębnów (testy, diagnostyka)
      const ic = m.icons(44);
      $$('.paytable .pt-sym', view).forEach((el, i) => { el.innerHTML = pt[i].combo.map((s) => (s === 'any' ? '<b class="pt-any">✱</b>' : `<img src="${ic[s]}" alt="">`)).join(''); });
    }).catch(() => {});
    // oczekiwania kończą się też przy wyjściu z gry (spin dokańcza się bez animacji i aktualizuje saldo)
    const pend = new Set();
    onLeave(() => { alive = false; auto = null; timers.forEach(clearTimeout); pend.forEach((f) => f()); pend.clear(); GL?.dispose(); GL = null; });
    const wait = (ms) => new Promise((res) => { pend.add(res); timers.push(setTimeout(() => { pend.delete(res); res(); }, ms)); });

    $$('#sl-mode button').forEach((b) => (b.onclick = () => {
      if (auto) return;
      mode = b.dataset.m;
      $$('#sl-mode button').forEach((x) => x.classList.toggle('active', x === b));
      $('#sl-auto').classList.toggle('hidden', mode !== 'auto');
      setBtn();
    }));

    function setBtn() {
      if (auto) {
        btn.className = 'btn btn-red btn-lg btn-block';
        btn.innerHTML = 'Zatrzymaj auto';
        btn.disabled = false;
      } else {
        btn.className = 'btn btn-green btn-lg btn-block';
        btn.innerHTML = mode === 'auto' ? `${I.slots}Start auto` : `${I.slots}Kręć`;
        btn.disabled = spinning;
      }
      $$('#sl-mode button, #sl-count, #sl-stopwin, #sl-stoplow').forEach((el) => (el.disabled = !!auto));
      btn.toggleAttribute('data-no-cost', !!auto);
      $('#sl-bet').disabled = !!auto;
    }

    /** Jeden spin z animacją. Zwraca wynik albo null przy błędzie. */
    async function spinOnce() {
      spinning = true; setBtn();
      clearPop(stage);
      $('#reels').classList.remove('win');
      GL?.clear();
      let r;
      try {
        r = await api('/games/slots/spin', { amount: getBet() / 100 });
      } catch (e) {
        toast(e.message, 'err'); spinning = false; setBtn(); return null;
      }
      if (!alive) return null;
      showBalance(r.user.balance - r.payout);
      Sound.play('reelStart');
      const reels = $$('#reels .reel');
      if (GL) await spinGL(r);
      else {
        const symH = $('.sym', reels[0]).offsetHeight;
        const quick = fast.checked;
        let maxT = 0;
        reels.forEach((reel, i) => {
          const strip = $('.reel-strip', reel);
          const current = $$('.sym', strip).slice(0, 3).map((e) => e.innerHTML);
          const fillers = Array.from({ length: (quick ? 10 : 24) + i * (quick ? 4 : 8) }, () => SYM[randSym()]);
          const final = r.grid[i].map((s) => SYM[s]);
          const all = [...final, ...fillers, ...current];
          strip.style.transition = 'none';
          strip.innerHTML = all.map((h) => `<div class="sym">${h}</div>`).join('');
          strip.style.transform = `translateY(-${(all.length - 3) * symH}px)`;
          void strip.offsetHeight;
          const dur = (quick ? 0.7 : 1.7) + i * (quick ? 0.25 : 0.55);
          maxT = Math.max(maxT, dur);
          strip.style.transition = `transform ${dur}s cubic-bezier(.12,.72,.2,1.04)`;
          strip.style.transform = 'translateY(0)';
          timers.push(setTimeout(() => Sound.play('reelStop'), dur * 1000 - 40));
        });
        // tykanie bębnów w trakcie kręcenia
        const tickEnd = performance.now() + maxT * 1000 - 250;
        const tick = () => { if (alive && performance.now() < tickEnd) { Sound.play('tick', 0.6); timers.push(setTimeout(tick, quick ? 60 : 85)); } };
        tick();
        await wait(maxT * 1000 + 120);
      }
      if (!alive) { setUser(r.user); return null; }
      reels.forEach((reel, i) => {
        const strip = $('.reel-strip', reel);
        strip.style.transition = 'none';
        strip.innerHTML = r.grid[i].map((s) => `<div class="sym">${SYM[s]}</div>`).join('');
      });
      setUser(r.user);
      if (r.won) {
        $('#reels').classList.add('win');
        // podświetlenie wygrywających symboli: trzy takie same – cała linia, inaczej dwie wiśnie
        GL?.win(r.line.every((s) => s === r.line[0]) ? [[0, 1], [1, 1], [2, 1]] : r.line.map((s, i) => (s === 'cherry' ? [i, 1] : null)).filter(Boolean), r.multiplier);
        resultPop(stage, { mult: r.multiplier, payout: r.payout, kind: r.payout > r.bet ? 'win' : 'push' });
      }
      pushRecent(stage, r.won ? `${String(r.multiplier).replace('.', ',')}×` : '0×', r.payout > r.bet);
      spinning = false; setBtn();
      return r;
    }

    /** Kręcenie na bębnach WebGL – te same czasy co bębny CSS; gdy dwa pierwsze symbole na linii są takie same,
        trzeci bęben kręci się dłużej (tylko oprawa – wynik jest już znany). */
    async function spinGL(r) {
      const quick = fast.checked;
      const durs = [0, 1, 2].map((i) => (quick ? 0.7 : 1.7) + i * (quick ? 0.25 : 0.55));
      const steps = [0, 1, 2].map((i) => (quick ? 10 : 24) + i * (quick ? 4 : 8));
      const antic = r.grid[0][1] === r.grid[1][1];
      if (antic) { durs[2] += quick ? 0.45 : 1.0; steps[2] += quick ? 6 : 14; }
      const tickEnd = performance.now() + durs[2] * 1000 - 250;
      const tick = () => { if (alive && performance.now() < tickEnd) { Sound.play('tick', 0.6); timers.push(setTimeout(tick, quick ? 60 : 85)); } };
      tick();
      await GL.spin(r.grid, { durs, steps, antic, onStop: () => { if (alive) Sound.play('reelStop'); } });
      if (alive) await wait(120);
    }

    async function runAuto() {
      const total = +$('#sl-count').value;
      const stopWin = Math.round((parseFloat($('#sl-stopwin').value) || 0) * 100);
      const stopLow = Math.round((parseFloat($('#sl-stoplow').value) || 0) * 100);
      const stats = { done: 0, profit: 0 };
      auto = stats;
      $('#sl-autostat').classList.remove('hidden');
      setBtn();
      let reason = 'Auto zakończone';
      while (auto && alive) {
        if (total && auto.done >= total) { reason = `Auto zakończone: ${total} spinów`; break; }
        if (stopLow && (state.user?.balance ?? 0) - getBet() < stopLow) { reason = 'Zatrzymano grę, bo kolejna stawka obniżyłaby saldo poniżej limitu'; break; }
        $('#sl-autoinfo').innerHTML = `spin ${auto.done + 1}${total ? ' / ' + total : ''} · bilans <span class="${auto.profit >= 0 ? 'pos' : 'neg'}">${auto.profit >= 0 ? '+' : ''}${fmt(auto.profit)}</span>`;
        const r = await spinOnce();
        if (!r || !auto) { reason = r ? 'Auto zatrzymane' : 'Auto przerwane'; break; }
        auto.done++; auto.profit += r.payout - r.bet;
        $('#sl-autoinfo').innerHTML = `${auto.done}${total ? ' / ' + total : ''} · bilans <span class="${auto.profit >= 0 ? 'pos' : 'neg'}">${auto.profit >= 0 ? '+' : ''}${fmt(auto.profit)}</span>`;
        if (stopWin && r.payout >= stopWin) { reason = `Auto zatrzymane: wygrana ${fmt(r.payout)} ŻK`; break; }
        await wait(fast.checked ? 250 : 550);
      }
      if (alive) {
        const summary = stats.done ? ` (${stats.done} ${stats.done === 1 ? 'spin' : 'spinów'}, bilans ${stats.profit >= 0 ? '+' : ''}${fmt(stats.profit)} ŻK)` : '';
        toast(reason + summary, 'ok');
      }
      auto = null;
      setBtn();
    }

    btn.onclick = () => {
      if (!requireLogin()) return;
      if (auto) { auto = null; btn.disabled = true; btn.innerHTML = 'Zatrzymuję…'; return; }
      if (spinning) return;
      if (mode === 'auto') runAuto(); else spinOnce();
    };
  });
})();
