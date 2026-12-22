/* Diabełskie Kasyno – Blackjack Live: wspólny stół. */
'use strict';

(() => {
  const { I, toast, coin, fmt, esc, nk, $, $$, route, onLeave, requireLogin } = App;
  const G = Games;
  const { syncUser, secs, liveBadge, liveExtras } = window.Live;

  // ═════════════════════════ BLACKJACK PRZY STOLE ═════════════════════════
  // Najpierw zajmujesz miejsce (kliknięcie wolnego miejsca), potem obstawiasz.
  route('live_blackjack', (view) => {
    view.innerHTML = `
      <div class="game-shell fit">
        <div class="game-side">
          <div class="live-status" id="mb-status"><div class="ls-text">Łączenie…</div><div class="ls-bar"><i id="mb-bar"></i></div></div>
          <div class="mb-hint" id="mb-hint">${I.spade}<span><b>Kliknij wolne miejsce</b> przy stole, aby usiąść.</span></div>
          ${G.betField('mb-bet', 'live_blackjack')}
          <button class="btn btn-green btn-lg btn-block" id="mb-betbtn" disabled>${I.spade}Postaw zakład</button>
          <div class="bj-actions">
            <button class="btn" data-a="hit" disabled>Dobierz</button>
            <button class="btn" data-a="stand" disabled>Stój</button>
            <button class="btn" data-a="double" disabled>Podwój</button>
            <button class="btn" data-a="split" disabled>Rozdziel</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="mb-cancel" disabled>Wycofaj zakład</button>
            <button class="btn btn-sm btn-ghost" id="mb-leave" disabled>Wstań od stołu</button>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Usiądź na wolnym miejscu, a potem postaw zakład. Rozdanie startuje 10 s po pierwszym zakładzie. Gracze grają po kolei – na ruch jest 20 s, potem automatycznie „Stój”. Parę kart o tej samej wartości możesz rozdzielić na dwie ręce. Krupier stoi na 17, blackjack płaci 3:2.</p>
        </div>
        <div class="game-stage" id="mb-stage">
          <div class="bj-table live">
            <div class="cr-live">${liveBadge}</div>
            <div class="bj-area" id="mb-dealer"></div>
            <div class="bj-rules"><b>BLACKJACK PŁACI 3 DO 2</b>Krupier musi dobierać do 16 i stać na 17</div>
            <div class="mb-seats" id="mb-seats"></div>
          </div>
        </div>
      </div>
      ${G.gameFooter('Blackjack przy stole', 'live_blackjack')}`;

    const getBet = G.wireBet(view, 'mb-bet', 'live_blackjack');
    const betBtn = $('#mb-betbtn'), cancelBtn = $('#mb-cancel'), leaveBtn = $('#mb-leave');
    const actBtns = $$('.bj-actions [data-a]'), stage = $('#mb-stage'), seatsEl = $('#mb-seats');
    let st = null, busy = false, shown = { dealer: 0, hidden: false, hands: {} }, poppedRound = null, myTurnKey = null;

    const seated = () => st && st.mySeat != null;
    const bettingOpen = () => st && (st.phase === 'waiting' || st.phase === 'betting');

    function drawStatus() {
      if (!st || link.paused) return;
      const left = st.deadline ? st.deadline - srvNow() : 0;
      const turn = st.seats.find((s) => s.seat === st.turnSeat);
      let text, pct = 0;
      if (st.phase === 'waiting') text = seated() ? '<b>Postaw zakład</b>, aby rozpocząć rozdanie' : 'Stół czeka na graczy – <b>kliknij wolne miejsce</b>';
      else if (st.phase === 'betting') { text = `Rozdanie za <b>${secs(left)} s</b> – obstawiaj!`; pct = (left / 10000) * 100; }
      else if (st.phase === 'playing') {
        const hand = turn && turn.hands.length > 1 ? ` (ręka ${turn.activeHand})` : '';
        text = turn?.mine ? `<b>Twój ruch${hand}!</b> Zostało ${secs(left)} s` : `Ruch gracza <b>${esc(turn?.username ?? '')}</b>${hand} · ${secs(left)} s`;
        pct = (left / 20000) * 100;
      } else text = `<b>Wyniki rozdania</b> · następne za ${secs(left)} s`;
      $('#mb-status .ls-text').innerHTML = text;
      $('#mb-bar').style.width = Math.max(0, Math.min(100, pct)) + '%';
      $('#mb-status').className = `live-status ${st.phase === 'playing' && turn?.mine ? 'myturn' : st.phase}`;
    }
    const statusTimer = setInterval(drawStatus, 200);
    // oprawa kart (js/fx/games/cards.js: rozdanie z buta, obrót 3D); bez niej – animacje CSS
    let C = null;
    if (typeof FX !== 'undefined') FX.game('cards').then((m) => { if (m && stage.isConnected) C = m.createCards({ table: $('.bj-table', stage) || stage, key: 'live_blackjack' }); });
    onLeave(() => { clearInterval(statusTimer); C?.reset(); });

    const RES = G.RESULT_TXT;
    const SHORT = { win: 'Wygr.', blackjack: 'BJ', push: 'Remis', lose: 'Przegr.', bust: 'Fura' };   // dla dwóch rąk po splicie
    let STEP = 400;
    // Kolejka rozdania liczona w czasie (nie w odświeżeniach): każda nowa karta dostaje stałą chwilę startu.
    // Stół odświeża się co sekundę – wcześniej przerysowanie w trakcie rozdania pokazywało od razu karty,
    // które jeszcze czekały na swoją kolej, i całe rozdanie wyglądało na ok. 2× szybsze.
    let dealAt = new Map(), queueEnd = 0, staticKey = '';
    const DEAL_MS = 700;                                   // ile trwa lot jednej karty (karta w locie nie jest przerysowywana)
    /** Klasa i opóźnienie animacji karty o kluczu id; kind: 'deal' | 'flip'. Nowa karta trafia na koniec kolejki. */
    function cardAnim(id, kind, k) {
      const now = performance.now();
      let at = dealAt.get(id);
      if (at === undefined) {
        at = Math.max(now, queueEnd);
        queueEnd = at + STEP;
        dealAt.set(id, at);
        k.fresh = true;
        Sound.later(at - now, kind === 'flip' ? 'flip' : 'card');
      }
      k.end = Math.max(k.end, at + STEP);
      if (at > now) { k.pending = true; return { cls: kind, delay: at - now }; }
      if (now - at < DEAL_MS) k.flying = true;
      return { cls: '', delay: 0 };
    }

    function handHtml(s, h, idx, k) {
      const keyId = `${s.seat}-${idx}`;
      const before = shown.hands[keyId] ?? 0;
      const cards = h.cards.map((c, i) => {
        if (i < before && !dealAt.has(`${keyId}-${i}`)) return G.cardHtml(c, '', 0);     // karta sprzed wejścia na stronę
        const a = cardAnim(`${keyId}-${i}`, 'deal', k);
        return G.cardHtml(c, a.cls, a.delay);
      }).join('');
      const resCls = h.result ? (h.result === 'win' || h.result === 'blackjack' ? 'win' : h.result === 'push' ? 'push' : 'lose') : '';
      // wynik na kartach (stały wygląd – stół odświeża się co sekundę, więc bez animacji)
      const cardsRes = h.result === 'blackjack' ? 'res-bj' : h.result === 'win' ? 'res-win' : h.result === 'bust' ? 'res-bust' : '';
      const active = st.phase === 'playing' && st.turnSeat === s.seat && s.hands.length > 1 && s.activeHand === idx + 1;
      return `<div class="mb-hand ${active ? 'active' : ''}">
        <div class="bj-cards ${cardsRes}">${cards}</div>
        <div class="bj-total ${resCls}">${h.result ? (s.hands.length > 1 ? SHORT[h.result] : RES[h.result]) + ' · ' : ''}${h.soft && h.total < 21 && !h.result ? `${h.total - 10}/${h.total}` : h.total}</div>
        ${s.hands.length > 1 ? `<div class="mb-hbet">${fmt(h.bet)}${h.doubled ? ' ×2' : ''}</div>` : ''}
      </div>`;
    }

    function draw() {
      // Nowe rozdanie poznajemy po kartach krupiera (numer rundy zmienia się już przy wynikach,
      // więc nie nadaje się do tego – inaczej karty "rozdawały się" drugi raz razem z dźwiękiem).
      const d = st.dealer.cards;
      if (!d.length || d.length < shown.dealer || (shown.d0 && d[0] !== shown.d0)) { shown = { dealer: 0, hidden: false, hands: {} }; dealAt = new Map(); queueEnd = 0; }
      shown.d0 = d[0] || null;
      const k = { end: performance.now(), fresh: false, pending: false, flying: false };
      STEP = C?.fast() ? 260 : 400;
      const seatsHtml = [];
      for (let n = 1; n <= st.maxSeats; n++) {
        const s = st.seats.find((x) => x.seat === n);
        if (!s) {
          const can = !seated();
          seatsHtml.push(`<button class="mb-seat empty ${can ? 'joinable' : ''}" data-seat="${n}" ${can ? '' : 'disabled'}>
            <div class="mb-free">${can ? `${I.plus}<span>Usiądź tutaj</span><small>miejsce ${n}</small>` : `<span>Wolne miejsce ${n}</span>`}</div></button>`);
          continue;
        }
        const turn = st.phase === 'playing' && st.turnSeat === n;
        const totalBet = s.hands.reduce((a, h) => a + h.bet, 0) || s.bet || 0;
        const pushOnly = s.hands.length && s.hands.every((h) => h.result === 'push');
        let body;
        if (s.hands.some((h) => h.cards.length)) body = `<div class="mb-hands">${s.hands.map((h, i) => handHtml(s, h, i, k)).join('')}</div>`;
        else if (s.hasBet) body = '<div class="mb-wait">czeka na karty</div>';
        else if (st.phase === 'playing' || st.phase === 'results') body = '<div class="mb-wait">gra od następnego rozdania</div>';
        else body = `<div class="mb-wait">${s.mine ? 'postaw zakład' : 'bez zakładu'}</div>`;
        seatsHtml.push(`<div class="mb-seat ${s.mine ? 'mine' : ''} ${turn ? 'turn' : ''} ${s.hands.length > 1 ? 'split' : ''}">
          ${body}
          <div class="mb-name">${s.mine ? '<b>Ty</b>' : nk(s.username)}</div>
          <div class="mb-bet">${s.hasBet ? `${coin()}${fmt(totalBet)}` : '<span class="dim">—</span>'}${s.payout ? (pushOnly ? ` <span class="dim">zwrot ${fmt(s.payout)}</span>` : ` <span class="pos">+${fmt(s.payout)}</span>`) : ''}</div>
        </div>`);
      }
      // krupier: karty po kartach graczy; odkrycie zakrytej karty = odwrócenie
      const dealerHtml = st.dealer.cards.map((c, i) => {
        // odkrycie zakrytej karty to osobna animacja (klucz d-1-flip), zwykła karta krupiera – d-i
        const flip = (shown.hidden || dealAt.has('d-1-flip')) && i === 1 && c !== '??';
        if (!flip && i < shown.dealer && !dealAt.has(`d-${i}`)) return G.cardHtml(c, '', 0);
        const a = cardAnim(flip ? 'd-1-flip' : `d-${i}`, flip ? 'flip' : 'deal', k);
        return G.cardHtml(c, a.cls, a.delay);
      }).join('');
      const dealerBox = st.dealer.cards.length
        ? `<div class="bj-cards ${st.phase === 'results' && st.dealer.total > 21 ? 'res-bust' : ''}">${dealerHtml}</div><div class="bj-total">Krupier · ${st.dealer.total}</div>`
        : '<div class="mb-empty-dealer">Krupier czeka na rozdanie</div>';
      const seatsBox = seatsHtml.join('');
      // Bez zmian na stole (te same karty, sumy, zakłady) nie ruszamy DOM – trwające animacje lecą dalej.
      // Przy zmianie przerysowujemy, ale karty w kolejce dostają resztę swojego opóźnienia, a karta w locie
      // czeka na koniec lotu (przerysujemy ją przy następnym odświeżeniu).
      const key = (dealerBox + '|' + seatsBox).replace(/ style="animation-delay:[\d.]+ms"/g, '').replace(/\b(deal|flip)\b/g, '').replace(/\s+/g, ' ').replace(/ "/g, '"');
      const changed = key !== staticKey;
      if (changed && !(k.flying && !k.fresh)) {
        staticKey = key;
        $('#mb-dealer').innerHTML = dealerBox;
        seatsEl.innerHTML = seatsBox;
        C?.run(stage);
      }
      shown.dealer = st.dealer.cards.length;
      shown.hidden = st.dealer.cards.includes('??');
      for (const s of st.seats) s.hands.forEach((h, i) => { shown.hands[`${s.seat}-${i}`] = h.cards.length; });
      return Math.max(0, k.end - performance.now());
    }

    function setButtons() {
      const me = st?.seats.find((s) => s.mine);
      $$('.mb-seat.joinable', seatsEl).forEach((seat) => { seat.disabled = link.paused; });
      betBtn.disabled = link.paused || busy || !seated() || !bettingOpen() || !!me?.hasBet;
      betBtn.toggleAttribute('data-no-cost', !!me?.hasBet);
      betBtn.innerHTML = me?.hasBet ? `${I.spade}Zakład postawiony` : `${I.spade}Postaw zakład`;
      cancelBtn.disabled = link.paused || busy || !(me?.hasBet && bettingOpen());
      leaveBtn.disabled = link.paused || busy || !seated() || (me?.hasBet && st.phase === 'playing');
      actBtns.forEach((b) => (b.disabled = link.paused || busy || !st || !st.actions.includes(b.dataset.a)));
      $('#mb-bet').disabled = !!me?.hasBet;
      $('#mb-hint').innerHTML = seated()
        ? `${I.spade}<span>Siedzisz na miejscu <b>${st.mySeat}</b>. ${me?.hasBet ? 'Zakład przyjęty.' : bettingOpen() ? 'Ustaw stawkę i kliknij <b>Postaw zakład</b>.' : 'Zakład postawisz w następnym rozdaniu.'}</span>`
        : `${I.spade}<span><b>Kliknij wolne miejsce</b> przy stole, aby usiąść.</span>`;
    }

    let setFair = null;
    function apply(r) {
      st = r;
      (setFair ||= liveExtras(view, 'live_blackjack'))(r.fair);
      syncUser(r.user);
      const dealWait = draw();
      drawStatus(); setButtons();
      const turnKey = st.phase === 'playing' ? `${st.roundNo}-${st.turnSeat}` : null;
      const turn = st.seats.find((s) => s.seat === st.turnSeat);
      if (turnKey && turn?.mine && myTurnKey !== turnKey) Sound.later(dealWait, 'myturn');
      myTurnKey = turnKey;
      if (st.phase === 'results' && poppedRound !== st.roundNo) {
        poppedRound = st.roundNo;
        const mine = st.seats.find((s) => s.mine && s.hasBet);
        if (mine) {
          const bet = mine.hands.reduce((a, h) => a + h.bet, 0);
          setTimeout(() => {
            if (stage.isConnected && !link.paused && st.roundNo === r.roundNo && st.phase === 'results')
              G.resultPop(stage, { mult: mine.payout / bet, payout: mine.payout, kind: mine.payout > bet ? 'win' : mine.payout === bet ? 'push' : 'lose' });
          }, dealWait + 500);
        }
      }
    }

    const link = liveConnection(view, '/live/blackjack', apply, { lock: setButtons });
    const { now: srvNow, load } = link;
    link.poll(1000, () => busy);

    async function act(path, body, sound) {
      if (link.paused || busy) return;
      busy = true; setButtons();
      try { await load(path, body); if (sound) Sound.play(sound); } catch (e) { toast(e.message, 'err'); } finally { busy = false; if (st) setButtons(); }
    }
    seatsEl.addEventListener('click', (e) => {
      const seat = e.target.closest('.mb-seat.joinable');
      if (link.paused || !seat || !requireLogin()) return;
      act('/live/blackjack/sit', { seat: +seat.dataset.seat }, 'click');
    });
    betBtn.onclick = () => act('/live/blackjack/bet', { amount: getBet() / 100 }, 'chip');
    cancelBtn.onclick = () => act('/live/blackjack/cancel', {});
    leaveBtn.onclick = () => act('/live/blackjack/leave', {});
    actBtns.forEach((b) => (b.onclick = () => act('/live/blackjack/action', { action: b.dataset.a })));
  });
})();
