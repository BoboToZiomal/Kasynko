/* Diabełskie Kasyno – blackjack solo. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, $, $$, route, onLeave, setUser, showBalance, requireLogin, state } = App;
  const { betField, wireBet, gameFooter, resultPop, clearPop, pushRecent, cardHtml, RESULT_TXT } = Games;

  route('blackjack', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('bj-bet', 'blackjack')}
          <button class="btn btn-green btn-lg btn-block" id="bj-deal">${I.spade}Rozdaj</button>
          <div class="bj-actions">
            <button class="btn" data-a="hit" disabled>Dobierz</button>
            <button class="btn" data-a="stand" disabled>Stój</button>
            <button class="btn" data-a="double" disabled>Podwój</button>
            <button class="btn" data-a="split" disabled>Rozdziel</button>
          </div>
          <p class="dim" style="font-size:13px;margin:0">6 talii · krupier stoi na 17 · blackjack płaci 3:2 · podwojenie na dwóch kartach · jeden split.</p>
        </div>
        <div class="game-stage" id="bj-stage">
          <div class="bj-table">
            <div class="bj-area" id="bj-dealer"></div>
            <div class="bj-rules"><b>BLACKJACK PŁACI 3 DO 2</b>Krupier musi dobierać do 16 i stać na 17</div>
            <div class="bj-area" id="bj-player"></div>
            <div class="bj-msg" id="bj-msg">Ustaw stawkę i kliknij „Rozdaj”</div>
          </div>
        </div>
      </div>
      ${gameFooter('Blackjack', 'blackjack')}`;

    const getBet = wireBet(view, 'bj-bet', 'blackjack');
    const dealBtn = $('#bj-deal');
    const actBtns = $$('.bj-actions .btn');
    let prev = { dealer: 0, hands: [], hidden: false };
    let busy = false, lastTot = [];
    const timers = [];
    // oprawa kart (js/fx/games/cards.js: rozdanie z buta, obrót 3D, wynik ręki); bez niej – animacje CSS
    let C = null;
    if (typeof FX !== 'undefined') FX.game('cards').then((m) => { if (m && dealBtn.isConnected) C = m.createCards({ table: $('.bj-table', view), key: 'blackjack' }); });
    onLeave(() => { timers.forEach(clearTimeout); C?.reset(); });

    function draw(game, fresh) {
      if (!game) return;
      $('#bj-msg').classList.add('hidden');
      if (fresh) prev = { dealer: 0, hands: [], hidden: false };
      let k = 0;
      const step = C?.fast() ? 340 : 560;
      const revealFrom = prev.hidden && game.phase === 'done' ? 1 : prev.dealer;
      // Kolejność rozdawania: najpierw karty gracza, potem krupiera (przy rozdaniu naprzemiennie).
      const handsHtml = game.hands.map((h, hi) => {
        // po splicie druga karta każdej ręki jest nowa
        const before = fresh ? 0 : prev.hands.length !== game.hands.length ? 1 : (prev.hands[hi] ?? 0);
        const cards = h.cards.map((c, ci) => {
          const isNew = ci >= before;
          const delay = isNew ? (fresh ? ci * 2 * step : k++ * step) : 0;
          if (isNew) Sound.later(delay, 'card');
          return cardHtml(c, isNew ? 'deal' : '', delay);
        }).join('');
        const resCls = h.result ? (h.result === 'win' || h.result === 'blackjack' ? 'win' : h.result === 'push' ? 'push' : 'lose') : '';
        const totalTxt = h.soft && h.total < 21 && !h.result ? `${h.total - 10}/${h.total}` : h.total;
        return `<div class="bj-hand ${game.phase === 'player' && hi === game.active && game.hands.length > 1 ? 'active' : ''}">
          <div class="bj-cards">${cards}</div>
          <div class="bj-total ${resCls}">${h.result ? RESULT_TXT[h.result] + ' · ' : ''}${totalTxt}</div>
          <div class="tag">${coin().replace('<svg', '<svg style="width:14px;height:14px;display:inline;vertical-align:-2px"')} ${fmt(h.bet)}${h.doubled ? ' (×2)' : ''}</div>
        </div>`;
      }).join('');
      const playerNew = k;
      const dealerCards = game.dealer.cards.map((c, ci) => {
        const isNew = ci >= revealFrom;
        const delay = isNew ? (fresh ? (ci * 2 + 1) * step : (playerNew + (ci - revealFrom)) * step) : 0;
        const flip = isNew && !fresh && prev.hidden && ci === 1;           // odkrycie zakrytej karty krupiera
        if (isNew) Sound.later(delay, flip ? 'flip' : 'card');
        return cardHtml(c, isNew ? (flip ? 'flip' : 'deal') : '', delay);
      }).join('');
      $('#bj-dealer').innerHTML = `<div class="bj-cards">${dealerCards}</div><div class="bj-total">${game.dealer.total}</div>`;
      $('#bj-player').innerHTML = `<div class="bj-hands">${handsHtml}</div>`;
      const newCount = fresh ? game.hands[0].cards.length + game.dealer.cards.length : playerNew + Math.max(0, game.dealer.cards.length - revealFrom);
      prev = { dealer: game.dealer.cards.length, hands: game.hands.map((h) => h.cards.length), hidden: game.phase === 'player' };
      const wait = newCount * step + 350;
      // z oprawą: zmienione sumy (i napis wyniku) dopiero po wylądowaniu kart – bez zdradzania wyniku przed czasem
      const tots = $$('#bj-stage .bj-total');
      if (C && newCount && !fresh) tots.forEach((t, i) => { if (lastTot[i] !== t.textContent) t.classList.add('fx-hold'); });
      else if (C && fresh) tots.forEach((t) => t.classList.add('fx-hold'));
      lastTot = tots.map((t) => t.textContent);
      C?.run($('#bj-stage'));   // po ukryciu sum: run() mierzy karty (przeliczenie stylów), sumy nie mogą mignąć
      if (C) timers.push(setTimeout(() => $$('#bj-stage .bj-total.fx-hold').forEach((t) => t.classList.remove('fx-hold')), Math.max(0, wait - 300)));
      return wait;
    }

    function controls(game) {
      const active = game && game.phase === 'player';
      dealBtn.disabled = busy || active;
      $('#bj-bet').disabled = active;
      actBtns.forEach((b) => (b.disabled = busy || !active || !game.actions.includes(b.dataset.a)));
    }

    function finish(game, user, wait) {
      busy = true;
      controls(game);
      timers.push(setTimeout(() => {
        busy = false;
        controls(game);
        if (game.phase === 'done') {
          // wynik na kartach: blackjack – złoto, wygrana – zieleń, fura – czerwień (także fura krupiera)
          if (C) {
            $$('#bj-player .bj-hand').forEach((el, i) => {
              const res = game.hands[i]?.result;
              const kind = res === 'blackjack' ? 'bj' : res === 'win' ? 'win' : res === 'bust' ? 'bust' : res === 'lose' ? 'lose' : null;
              if (kind) C.mark($$('.pcard', el), kind);
            });
            if (game.dealer.total > 21) C.mark($$('#bj-dealer .pcard'), 'bust');
          }
          setUser(user);
          const kind = game.payout > game.totalBet ? 'win' : game.payout === game.totalBet && game.payout > 0 ? 'push' : 'lose';
          resultPop($('#bj-stage'), { mult: game.payout / game.totalBet, payout: game.payout, kind });
          const best = game.hands.map((h) => RESULT_TXT[h.result]).join(' / ');
          pushRecent($('#bj-stage'), best, kind === 'win');
        }
      }, wait));
    }

    dealBtn.onclick = async () => {
      if (busy || !requireLogin()) return;
      Sound.play('chip');
      clearPop($('#bj-stage'));
      busy = true; controls(null);
      try {
        const r = await api('/games/blackjack/deal', { amount: getBet() / 100 });
        if (!dealBtn.isConnected) return;
        showBalance(r.user.balance - r.game.payout);
        const wait = draw(r.game, true);
        finish(r.game, r.user, wait);
        if (r.game.phase !== 'done') { const u = r.user; timers.push(setTimeout(() => setUser(u), wait)); }
      } catch (e) {
        toast(e.message, 'err');
        busy = false; controls(null);
      }
    };

    actBtns.forEach((b) => (b.onclick = async () => {
      if (busy) return;
      busy = true;
      actBtns.forEach((x) => (x.disabled = true));
      try {
        const r = await api('/games/blackjack/action', { action: b.dataset.a });
        if (!dealBtn.isConnected) return;
        if (r.game.phase === 'done') showBalance(r.user.balance - r.game.payout);
        else setUser(r.user);
        const wait = draw(r.game, false);
        finish(r.game, r.user, wait);
      } catch (e) {
        toast(e.message, 'err');
        busy = false;
        const g = await api('/games/blackjack').catch(() => null);
        controls(g?.game);
      }
    }));

    controls(null);
    if (state.user) {
      api('/games/blackjack').then(({ game }) => {
        if (game && game.phase === 'player') {
          draw(game, false);
          controls(game);
        }
      }).catch(() => {});
    }
  });
})();
