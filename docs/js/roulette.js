/* Diabełskie Kasyno – ruletka solo. */
'use strict';

(() => {
  const { I, api, toast, fmt, amt, $, $$, route, onLeave, setUser, showBalance, requireLogin, state } = App;
  const { stake, limitsFor, gameFooter, resultPop, clearPop, pushRecent, CHIPS, INSIDE, chipColor, shortAmt, rouletteBreakdown, bdRow, createWheel,
    createWheel3D, createWheelThree, boardHtml, boardHint, labelBet, wireBoard, presetPanel } = Games;

  route('roulette', (view) => {
    view.innerHTML = `
      <div class="game-shell r-shell">
        <div class="game-side">
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="r-undo">Cofnij</button>
            <button class="btn btn-sm" id="r-double" aria-label="2× moje zakłady" title="Podwój moje zakłady">2×</button>
            <button class="btn btn-sm" id="r-clear">Wyczyść</button>
          </div>
          <div id="r-presets"></div>
          <div class="dim r-help">
            <b>Jak stawiać żetony:</b>
            <span>środek pola — numer <b>35:1</b></span>
            <span>krawędź między 2 numerami — split <b>17:1</b></span>
            <span>dolna krawędź kolumny (3 numery w górę) — street <b>11:1</b></span>
            <span>róg 4 numerów — corner <b>8:1</b></span>
            <span>dolny róg między kolumnami (6 numerów) — linia <b>5:1</b></span>
            <span>tuzin / kolumna <b>2:1</b>, kolor / parzyste / połowa <b>1:1</b></span>
            <span>Prawy przycisk myszy zdejmuje żeton.</span>
          </div>
        </div>
        <div class="game-stage" id="r-stage">
          <div class="recent-results keep"></div>
          <div class="roulette-stage">
            <div class="wheel-wrap" id="wheel-wrap">
              <canvas id="wheel"></canvas>
              <div class="hub-num" id="hub-num">–</div>
            </div>
          </div>
          <div class="board-scroll"><div class="board" id="board">${boardHtml()}</div></div>
          ${boardHint}
        </div>
        <!-- przyklejony pasek: wartość żetonu, łączna stawka i „Zakręć” zawsze pod ręką (komputer i telefon) -->
        <div class="r-dock">
          <div class="r-dock-chips" id="chips" role="group" aria-label="Wartość żetonu">${CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}" aria-label="Żeton ${fmt(c.v)} ŻK">${shortAmt(c.v)}</button>`).join('')}</div>
          <div class="r-dock-total"><span class="muted">Łączna stawka</span><span id="r-total">${amt(0)}</span></div>
          <button class="btn btn-green btn-lg" id="r-spin">${I.roulette}Zakręć</button>
        </div>
      </div>
      ${gameFooter('Ruletka europejska', 'roulette', ' (łączna stawka)')}`;

    // koło three.js; bez WebGL2 albo gdy się nie załaduje – dotychczasowe koło 3D, a bez WebGL – koło 2D
    const oldWheel = () => {
      const w3 = createWheel3D($('.roulette-stage', view));
      $('#wheel-wrap').classList.toggle('w3-disc', !!w3);
      return w3 || createWheel($('#wheel'), $('#wheel-wrap'));
    };
    const three = createWheelThree($('.roulette-stage', view), oldWheel, { button: $('#r-spin'), board: $('#board') });
    if (three) $('#wheel-wrap').classList.add('w3-disc');
    const wheel = three || oldWheel();
    let alive = true;
    onLeave(() => { alive = false; wheel.destroy(); });
    const hub = $('#hub-num');
    let spinning = false;

    let chip = stake.chip('roulette');           // wspólna ostatnia stawka (np. 0,5 ŻK → żeton 0,5)
    const bets = new Map(); // klucz → setne ŻK
    const historyStack = [];

    const drawChips = () => {
      $$('#chips .chip-btn').forEach((b) => { const on = +b.dataset.v === chip; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    };
    $$('#chips .chip-btn').forEach((b) => (b.onclick = () => { chip = +b.dataset.v; stake.set(chip / 100); drawChips(); }));
    drawChips();
    // wybrany żeton widoczny w przewijanym rzędzie (telefon)
    $('#chips .chip-btn.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    window.scrollTo(0, 0);

    const board = $('#board');
    const total = () => [...bets.values()].reduce((a, b) => a + b, 0);
    const drawBets = () => {
      $$('[data-k]', board).forEach((el) => {
        $('.chip-on', el)?.remove();
        const v = bets.get(el.dataset.k);
        labelBet(el, v);
        if (v) el.insertAdjacentHTML('beforeend', `<span class="chip-on" style="--chip-c:${chipColor(v)}">${shortAmt(v)}</span>`);
      });
      $('#r-total').innerHTML = amt(total());
    };
    const clearWin = () => $$('.rc.win', board).forEach((c) => c.classList.remove('win'));

    /** Ile żetonów (w setnych ŻK) można jeszcze dołożyć na stół: limit gry i saldo gracza. */
    const room = () => {
      const capByLimit = Math.round(limitsFor('roulette').maxBet * 100);
      const cap = state.user ? Math.min(capByLimit, state.user.balance) : capByLimit;
      return cap - total();
    };
    const tooMuch = () => toast(state.user && state.user.balance < Math.round(limitsFor('roulette').maxBet * 100)
      ? 'Nie masz więcej żetonów do postawienia' : `Maksymalna łączna stawka w ruletce to ${fmt(limitsFor('roulette').maxBet * 100)} ŻK`, 'err');
    // Jeden wpis to zmiany wszystkich pól w jednym ruchu, w setnych ŻK.
    // Zdjęcie i wyczyszczenie też można cofnąć.
    function move(changes, undo = false) {
      if (!changes?.size) return;
      if (!undo) historyStack.push(changes);
      for (const [k, delta] of changes) {
        const value = (bets.get(k) || 0) + (undo ? -delta : delta);
        if (value) bets.set(k, value); else bets.delete(k);
      }
      clearWin();
      drawBets();
    }
    function place(k) {
      if (spinning) return;
      const amount = Math.min(chip, room());
      if (amount <= 0) return tooMuch();
      move(new Map([[k, amount]]));
      Sound.play('chip');
    }
    function remove(k, whole) {
      if (spinning || !bets.has(k)) return;
      let amount = bets.get(k);
      if (!whole) {
        // Prawy przycisk i przytrzymanie zdejmują ostatni pozostały żeton z tego pola.
        let removed = 0;
        for (let i = historyStack.length - 1; i >= 0; i--) {
          const delta = historyStack[i].get(k) || 0;
          if (delta > removed) { amount = delta - removed; break; }
          removed -= delta;
        }
      }
      move(new Map([[k, -amount]]));
      Sound.play('chip');
    }
    wireBoard(board, place, remove);

    $('#r-undo').onclick = () => { if (!spinning) move(historyStack.pop(), true); };
    presetPanel($('#r-presets'), {
      chip: () => chip,
      getBets: () => new Map(bets),
      apply(map, name) {
        if (spinning) return;
        const sum = [...map.values()].reduce((a, v) => a + v, 0);
        if (sum > room()) return tooMuch();
        move(map);
        Sound.play('chip');
        toast(`Postawiono: ${name} (${fmt(sum)} ŻK)`, 'ok');
      },
    });
    $('#r-clear').onclick = () => {
      if (!spinning) move(new Map([...bets].map(([k, v]) => [k, -v])));
    };
    $('#r-double').onclick = () => {
      if (spinning || !bets.size) return;
      if (total() > room()) return tooMuch();   // podwojenie przekroczyłoby saldo lub limit
      move(new Map(bets));
    };


    const spinBtn = $('#r-spin');
    /** Płynne przewinięcie do koła, jeśli nie widać go w całości (między górnym paskiem a paskiem z „Zakręć”). */
    const showWheel = () => {
      const st = $('.roulette-stage', view);
      if (!st) return;
      const r = st.getBoundingClientRect();
      const top = ($('.topbar')?.offsetHeight || 0) + 8;
      const bottom = $('.r-dock', view).getBoundingClientRect().top - 8;
      if (r.top >= top - 1 && r.bottom <= bottom + 1) return;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: Math.max(0, scrollY + r.top - top), behavior: reduce ? 'auto' : 'smooth' });
    };
    spinBtn.onclick = async () => {
      if (spinning || !requireLogin()) return;
      if (!bets.size) return toast('Postaw żetony na stole', 'err');
      spinning = true;
      spinBtn.disabled = true;
      showWheel();
      wheel.begin?.();
      clearWin();
      clearPop($('#r-stage'));
      const payload = [...bets].map(([k, v]) => {
        const [type, val] = k.split(':');
        const amount = v / 100;
        if (INSIDE.has(type)) return { type, numbers: val.split('-').map(Number), amount };
        return { type, value: val === '' ? null : +val, amount };
      });
      let r;
      try {
        r = await api('/games/roulette/spin', { bets: payload });
      } catch (e) {
        toast(e.message, 'err');
        spinning = false; spinBtn.disabled = false;
        wheel.cancel?.();
        return;
      }
      if (!alive) return;
      showBalance(r.user.balance - r.payout);
      hub.textContent = '';
      hub.classList.add('spinning');
      await wheel.spin(r.number);
      if (!alive) return;
      spinning = false;
      spinBtn.disabled = false;
      hub.classList.remove('spinning');
      hub.textContent = r.number;
      hub.style.color = r.color === 'red' ? '#ff5a78' : r.color === 'green' ? '#2fd08a' : '#fff';
      $(`.rc[data-k="straight:${r.number}"]`, board)?.classList.add('win');
      setUser(r.user);
      const won = r.payout > 0;
      const wins = rouletteBreakdown(r.number, payload.map((b) => ({ ...b, amount: Math.round(b.amount * 100) }))).filter((x) => x.won);
      resultPop($('#r-stage'), {
        mult: r.payout / r.bet, payout: r.payout, bet: r.bet, kind: r.payout > r.bet ? 'win' : won ? 'push' : 'lose',
        note: wins.length && payload.length > 1 ? `łącznie za ${fmt(r.bet)} ŻK` : '',
        lines: wins.slice(0, 4).map(bdRow),
      });
      pushRecent($('#r-stage'), String(r.number), r.payout > r.bet, 'n-' + r.color, wheel.animated);
    };
  });
})();
