/* Kasynko – widoki gier: ruletka, blackjack, automat, kości. Wyniki zawsze losuje serwer. */
'use strict';

const Games = (() => {
  const { I, api, toast, coin, fmt, amt, pln, esc, $, $$, route, onLeave, setUser, showBalance, requireLogin, state } = App;

  // ───────────────────────── wspólne elementy ─────────────────────────
  const store = {
    get(k, d) { try { const v = localStorage.getItem('kasynko.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('kasynko.' + k, JSON.stringify(v)); } catch { /* brak dostępu */ } },
  };

  function betField(id, value) {
    return `<div class="field" style="margin:0">
      <label for="${id}">Kwota zakładu <span class="dim" id="${id}-pln"></span></label>
      <div class="input-group">
        <div class="input-wrap"><input class="input" id="${id}" type="number" inputmode="decimal" min="0" step="0.5" value="${value}"><span class="suffix">${coin()}</span></div>
        <button class="ig-btn" data-x="half" type="button">½</button>
        <button class="ig-btn" data-x="double" type="button">2×</button>
      </div></div>`;
  }
  function wireBet(root, id, key) {
    const input = $('#' + id, root);
    const upd = () => {
      const v = Number(input.value) || 0;
      $('#' + id + '-pln', root).textContent = '≈ ' + pln(Math.round(v * 100));
      store.set('bet.' + key, v);
    };
    $$('.ig-btn', input.closest('.input-group')).forEach((b) => (b.onclick = () => {
      let v = Number(input.value) || 0;
      v = b.dataset.x === 'half' ? v / 2 : v * 2;
      const { minBet, maxBet } = state.config;
      v = Math.min(maxBet, Math.max(minBet, Math.round(v * 100) / 100));
      input.value = v;
      upd();
    }));
    input.oninput = upd;
    upd();
    return () => Math.round((Number(input.value) || 0) * 100);
  }

  function gameFooter(name, extra = '') {
    return `<div class="game-footer"><span class="gf-title">${esc(name)}</span><span>Kasynko Originals</span>
      <span class="right">${extra || `Limity: ${fmt(state.config.minBet * 100)} – ${fmt(state.config.maxBet * 100)} ŻK`}</span></div>`;
  }

  let popTimer;
  function resultPop(host, { mult, payout, kind }) {
    clearPop(host);
    const el = document.createElement('div');
    el.className = `result-pop ${kind}`;
    const label = kind === 'lose' ? 'Przegrana' : `${mult.toFixed(2)}×`;
    el.innerHTML = `<div class="mult">${label}</div>${payout > 0 ? `<div class="won">${coin()}${fmt(payout)}</div>` : ''}`;
    host.append(el);
    clearTimeout(popTimer);
    popTimer = setTimeout(() => el.remove(), 2600);
  }
  const clearPop = (host) => $$('.result-pop', host).forEach((e) => e.remove());

  function pushRecent(host, text, won) {
    const box = $('.recent-results', host);
    if (!box) return;
    const s = document.createElement('span');
    s.className = won ? 'w' : '';
    s.textContent = text;
    box.prepend(s);
    while (box.children.length > 12) box.lastChild.remove();
  }

  const loginGate = () => `<div class="card" style="text-align:center;padding:40px">
      <h3 style="font-size:20px">Zaloguj się, aby zagrać</h3>
      <p class="muted">Każdy gracz ma własne konto i saldo żetonów kalcyjnych.</p>
      <button class="btn btn-blue btn-lg" onclick="App.authModal('login')">Zaloguj się</button>
      <button class="btn btn-ghost btn-lg" onclick="App.authModal('register')">Załóż konto</button></div>`;

  // ───────────────────────── RULETKA ─────────────────────────
  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const CHIPS = [
    { v: 50, c: '#7a8ba0' }, { v: 100, c: '#1475e1' }, { v: 500, c: '#e3264f' },
    { v: 1000, c: '#13a05a' }, { v: 2500, c: '#8c3cf0' }, { v: 10000, c: '#1b1b22' },
  ];
  const chipColor = (cents) => [...CHIPS].reverse().find((c) => cents >= c.v)?.c ?? CHIPS[0].c;
  const shortAmt = (cents) => {
    const v = cents / 100;
    if (v >= 1000) return (v / 1000).toFixed(v % 1000 ? 1 : 0).replace('.', ',') + 'k';
    return String(Math.round(v * 100) / 100).replace('.', ',');
  };

  function drawWheel(canvas) {
    const S = 600, R = S / 2;
    canvas.width = S; canvas.height = S;
    const ctx = canvas.getContext('2d');
    const seg = (Math.PI * 2) / 37;
    ctx.translate(R, R);
    // rant
    const rim = ctx.createRadialGradient(0, 0, R * 0.85, 0, 0, R);
    rim.addColorStop(0, '#3b2414'); rim.addColorStop(0.6, '#7a4a26'); rim.addColorStop(1, '#2a170b');
    ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c9a24b'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, 0, R * 0.93, 0, Math.PI * 2); ctx.stroke();
    // kieszenie
    WHEEL.forEach((n, i) => {
      const a = -Math.PI / 2 + i * seg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R * 0.92, a - seg / 2, a + seg / 2);
      ctx.closePath();
      ctx.fillStyle = n === 0 ? '#13a05a' : App.colorOf(n) === 'red' ? '#d81f45' : '#1c2229';
      ctx.fill();
      ctx.strokeStyle = '#c9a24b'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.save();
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 24px Rubik, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(n), 0, -R * 0.8);
      ctx.restore();
    });
    // wnętrze
    ctx.fillStyle = '#4a2c17'; ctx.beginPath(); ctx.arc(0, 0, R * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c9a24b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, R * 0.62, 0, Math.PI * 2); ctx.stroke();
    const cone = ctx.createRadialGradient(-40, -40, 10, 0, 0, R * 0.55);
    cone.addColorStop(0, '#9a6a3a'); cone.addColorStop(1, '#3a2010');
    ctx.fillStyle = cone; ctx.beginPath(); ctx.arc(0, 0, R * 0.55, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e0bd6a'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      ctx.save(); ctx.rotate((k * Math.PI) / 2);
      ctx.beginPath(); ctx.moveTo(0, -R * 0.15); ctx.lineTo(0, -R * 0.45); ctx.stroke();
      ctx.restore();
    }
  }

  function covers(type, value, n) {
    const RED = (x) => App.colorOf(x) === 'red';
    switch (type) {
      case 'straight': return n === value;
      case 'red': return n !== 0 && RED(n);
      case 'black': return n !== 0 && !RED(n);
      case 'odd': return n !== 0 && n % 2 === 1;
      case 'even': return n !== 0 && n % 2 === 0;
      case 'low': return n >= 1 && n <= 18;
      case 'high': return n >= 19;
      case 'dozen': return n !== 0 && Math.ceil(n / 12) === value;
      case 'column': return n !== 0 && ((n - 1) % 3) + 1 === value;
      default: return false;
    }
  }

  function boardHtml() {
    let h = `<div class="rc green zero" data-k="straight:0" style="grid-row:1/span 3;grid-column:1">0</div>`;
    for (let c = 0; c < 12; c++) {
      for (let r = 0; r < 3; r++) {
        const n = c * 3 + (3 - r);
        h += `<div class="rc ${App.colorOf(n)}" data-k="straight:${n}" style="grid-row:${r + 1};grid-column:${c + 2}">${n}</div>`;
      }
    }
    [3, 2, 1].forEach((col, r) => {
      h += `<div class="rc outside" data-k="column:${col}" style="grid-row:${r + 1};grid-column:14">2:1</div>`;
    });
    ['1–12', '13–24', '25–36'].forEach((t, i) => {
      h += `<div class="rc outside" data-k="dozen:${i + 1}" style="grid-row:4;grid-column:${2 + i * 4}/span 4">${t}</div>`;
    });
    const outs = [['low', '1–18'], ['even', 'Parzyste'], ['red', ''], ['black', ''], ['odd', 'Nieparzyste'], ['high', '19–36']];
    outs.forEach(([k, t], i) => {
      const cls = k === 'red' ? 'red-bet' : k === 'black' ? 'black-bet' : '';
      h += `<div class="rc outside ${cls}" data-k="${k}:" style="grid-row:5;grid-column:${2 + i * 2}/span 2">${t}</div>`;
    });
    return h;
  }

  route('roulette', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="field" style="margin:0"><label>Wartość żetonu</label>
            <div class="chips" id="chips">${CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}">${shortAmt(c.v)}</button>`).join('')}</div>
          </div>
          <div class="stat-pill"><span class="muted">Łączna stawka</span><span id="r-total">${amt(0)}</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="r-undo">Cofnij</button>
            <button class="btn btn-sm" id="r-double">2×</button>
            <button class="btn btn-sm" id="r-clear">Wyczyść</button>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="r-spin">${I.roulette}Zakręć</button>
          <p class="dim" style="font-size:13px;margin:0">Kliknij pole na stole, aby postawić żeton. Prawy przycisk myszy zdejmuje żeton. Wypłaty: numer 35:1, tuzin/kolumna 2:1, pozostałe 1:1.</p>
        </div>
        <div class="game-stage" id="r-stage">
          <div class="recent-results"></div>
          <div class="roulette-stage">
            <div class="wheel-wrap">
              <div class="pointer"></div>
              <canvas id="wheel"></canvas>
              <div class="ball-orbit" id="ball-orbit"><div class="ball"></div></div>
              <div class="hub-num" id="hub-num">–</div>
            </div>
            <div class="wheel-side">
              <div class="label">Ostatnie numery</div>
              <div class="last-nums" id="r-last"><span class="muted">Brak</span></div>
            </div>
          </div>
          <div class="board-scroll"><div class="board" id="board">${boardHtml()}</div></div>
        </div>
      </div>
      ${gameFooter('Ruletka europejska')}`;

    const canvas = $('#wheel');
    drawWheel(canvas);
    const orbit = $('#ball-orbit');
    const hub = $('#hub-num');
    let wheelRot = 0, ballRot = 0, spinning = false;

    let chip = store.get('chip', 100);
    if (!CHIPS.some((c) => c.v === chip)) chip = 100;
    const bets = new Map(); // klucz → setne ŻK
    const historyStack = [];

    const drawChips = () => {
      $$('#chips .chip-btn').forEach((b) => b.classList.toggle('active', +b.dataset.v === chip));
    };
    $$('#chips .chip-btn').forEach((b) => (b.onclick = () => { chip = +b.dataset.v; store.set('chip', chip); drawChips(); }));
    drawChips();

    const total = () => [...bets.values()].reduce((a, b) => a + b, 0);
    const drawBets = () => {
      $$('#board .rc').forEach((cell) => {
        $('.chip-on', cell)?.remove();
        const v = bets.get(cell.dataset.k);
        if (v) cell.insertAdjacentHTML('beforeend', `<span class="chip-on" style="--chip-c:${chipColor(v)}">${shortAmt(v)}</span>`);
      });
      $('#r-total').innerHTML = amt(total());
    };
    const clearWin = () => $$('#board .rc.win').forEach((c) => c.classList.remove('win'));

    const place = (key, amount) => {
      if (spinning) return;
      clearWin();
      bets.set(key, (bets.get(key) || 0) + amount);
      if (bets.get(key) <= 0) bets.delete(key);
      historyStack.push([key, amount]);
      drawBets();
    };

    const board = $('#board');
    board.addEventListener('click', (e) => {
      const cell = e.target.closest('.rc');
      if (cell) place(cell.dataset.k, chip);
    });
    board.addEventListener('contextmenu', (e) => {
      const cell = e.target.closest('.rc');
      if (!cell) return;
      e.preventDefault();
      const cur = bets.get(cell.dataset.k);
      if (cur) place(cell.dataset.k, -Math.min(cur, chip));
    });
    board.addEventListener('mouseover', (e) => {
      const cell = e.target.closest('.rc.outside');
      $$('#board .rc.hl').forEach((c) => c.classList.remove('hl'));
      if (!cell) return;
      const [type, v] = cell.dataset.k.split(':');
      $$('#board .rc:not(.outside)').forEach((c) => {
        const n = +c.dataset.k.split(':')[1];
        if (covers(type, v ? +v : null, n)) c.classList.add('hl');
      });
    });
    board.addEventListener('mouseleave', () => $$('#board .rc.hl').forEach((c) => c.classList.remove('hl')));

    $('#r-undo').onclick = () => {
      if (spinning) return;
      const last = historyStack.pop();
      if (!last) return;
      const [k, a] = last;
      const v = (bets.get(k) || 0) - a;
      if (v > 0) bets.set(k, v); else bets.delete(k);
      drawBets();
    };
    $('#r-clear').onclick = () => { if (!spinning) { bets.clear(); historyStack.length = 0; clearWin(); drawBets(); } };
    $('#r-double').onclick = () => {
      if (spinning) return;
      for (const [k, v] of bets) { bets.set(k, v * 2); historyStack.push([k, v]); }
      drawBets();
    };

    const drawLast = (nums) => {
      $('#r-last').innerHTML = nums.length ? nums.slice(0, 15).map(App.numChip).join('') : '<span class="muted">Brak</span>';
    };
    let lastNums = [];
    api('/lobby').then((l) => { lastNums = l.lastNumbers; drawLast(lastNums); }).catch(() => {});

    const mod = (a, m) => ((a % m) + m) % m;
    const spinBtn = $('#r-spin');
    spinBtn.onclick = async () => {
      if (spinning || !requireLogin()) return;
      if (!bets.size) return toast('Postaw żetony na stole', 'err');
      spinning = true;
      spinBtn.disabled = true;
      clearWin();
      clearPop($('#r-stage'));
      const payload = [...bets].map(([k, v]) => {
        const [type, val] = k.split(':');
        return { type, value: val === '' ? null : +val, amount: v / 100 };
      });
      let r;
      try {
        r = await api('/games/roulette/spin', { bets: payload });
      } catch (e) {
        toast(e.message, 'err');
        spinning = false; spinBtn.disabled = false;
        return;
      }
      showBalance(r.user.balance - r.payout);
      hub.textContent = '…';
      const seg = 360 / 37;
      const idx = WHEEL.indexOf(r.number);
      wheelRot = wheelRot + 360 * 5 + mod(-idx * seg - wheelRot, 360);
      ballRot = ballRot - 360 * 8 - mod(ballRot, 360);
      canvas.style.transform = `rotate(${wheelRot}deg)`;
      orbit.style.transform = `rotate(${ballRot}deg)`;
      const t = setTimeout(() => {
        spinning = false;
        spinBtn.disabled = false;
        hub.textContent = r.number;
        hub.style.color = r.color === 'red' ? '#ff5a78' : r.color === 'green' ? '#2fd08a' : '#fff';
        $(`#board .rc[data-k="straight:${r.number}"]`)?.classList.add('win');
        lastNums = [r.number, ...lastNums].slice(0, 15);
        drawLast(lastNums);
        setUser(r.user);
        const won = r.payout > 0;
        resultPop($('#r-stage'), { mult: r.payout / r.bet, payout: r.payout, kind: r.payout > r.bet ? 'win' : won ? 'push' : 'lose' });
        pushRecent($('#r-stage'), String(r.number), r.payout > r.bet);
      }, 5600);
      onLeave(() => clearTimeout(t));
    };
  });

  // ───────────────────────── BLACKJACK ─────────────────────────
  const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
  function cardHtml(card, cls = '', delay = 0) {
    const style = delay ? ` style="animation-delay:${delay}ms"` : '';
    if (card === '??') return `<div class="pcard back ${cls}"${style}></div>`;
    const rank = card.slice(0, -1), s = card.slice(-1);
    const red = s === 'H' || s === 'D';
    return `<div class="pcard ${red ? 'red' : ''} ${cls}"${style}>
      <div class="c-tl">${rank}<small>${SUIT[s]}</small></div><div class="c-mid">${SUIT[s]}</div>
      <div class="c-br">${rank}<small>${SUIT[s]}</small></div></div>`;
  }
  const RESULT_TXT = { win: 'Wygrana', blackjack: 'Blackjack!', push: 'Remis', lose: 'Przegrana', bust: 'Fura' };

  route('blackjack', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('bj-bet', store.get('bet.blackjack', 10))}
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
      ${gameFooter('Blackjack')}`;

    const getBet = wireBet(view, 'bj-bet', 'blackjack');
    const dealBtn = $('#bj-deal');
    const actBtns = $$('.bj-actions .btn');
    let prev = { dealer: 0, hands: [], hidden: false };
    let busy = false;
    const timers = [];
    onLeave(() => timers.forEach(clearTimeout));

    function draw(game, fresh) {
      if (!game) return;
      $('#bj-msg').classList.add('hidden');
      if (fresh) prev = { dealer: 0, hands: [], hidden: false };
      let k = 0;
      const step = 260;
      const revealFrom = prev.hidden && game.phase === 'done' ? 1 : prev.dealer;
      // Kolejność rozdawania: najpierw karty gracza, potem krupiera (przy rozdaniu naprzemiennie).
      const handsHtml = game.hands.map((h, hi) => {
        // po splicie druga karta każdej ręki jest nowa
        const before = fresh ? 0 : prev.hands.length !== game.hands.length ? 1 : (prev.hands[hi] ?? 0);
        const cards = h.cards.map((c, ci) => {
          const isNew = ci >= before;
          const delay = isNew ? (fresh ? ci * 2 * step : k++ * step) : 0;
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
        return cardHtml(c, isNew ? 'deal' : '', delay);
      }).join('');
      $('#bj-dealer').innerHTML = `<div class="bj-cards">${dealerCards}</div><div class="bj-total">${game.dealer.total}</div>`;
      $('#bj-player').innerHTML = `<div class="bj-hands">${handsHtml}</div>`;
      const newCount = fresh ? game.hands[0].cards.length + game.dealer.cards.length : playerNew + Math.max(0, game.dealer.cards.length - revealFrom);
      prev = { dealer: game.dealer.cards.length, hands: game.hands.map((h) => h.cards.length), hidden: game.phase === 'player' };
      return newCount * step + 350;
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
      clearPop($('#bj-stage'));
      busy = true; controls(null);
      try {
        const r = await api('/games/blackjack/deal', { amount: getBet() / 100 });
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

  // ───────────────────────── AUTOMAT ─────────────────────────
  const SYM = { cherry: '🍒', lemon: '🍋', grape: '🍇', bell: '🔔', star: '⭐', diamond: '💎', seven: '<span class="seven">7</span>' };
  const SYM_KEYS = Object.keys(SYM);
  const symbolHtml = (s) => SYM[s] ?? '';
  const randSym = () => SYM_KEYS[Math.floor(Math.random() * SYM_KEYS.length)];

  route('slots', (view) => {
    const pt = state.config.slotsPaytable;
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('sl-bet', store.get('bet.slots', 1))}
          <button class="btn btn-green btn-lg btn-block" id="sl-spin">${I.slots}Kręć</button>
          <label class="check"><input type="checkbox" id="sl-fast"> Szybkie kręcenie</label>
          <p class="dim" style="font-size:13px;margin:0">Wygrywa środkowa linia. Trzy takie same symbole lub dwie wiśnie. RTP ≈ 96,6%.</p>
        </div>
        <div class="game-stage" id="sl-stage">
          <div class="slots-stage">
            <div class="slot-machine">
              <div class="slot-title">SIÓDEMKI</div>
              <div class="reels" id="reels">
                ${[0, 1, 2].map(() => `<div class="reel"><div class="reel-strip">${[randSym(), randSym(), randSym()].map((s) => `<div class="sym">${SYM[s]}</div>`).join('')}</div></div>`).join('')}
                <div class="payline"></div>
              </div>
            </div>
            <div class="paytable">${pt.map((p) => `<div><span class="pt-sym">${p.combo.map((s) => (s === 'any' ? '✱' : SYM[s])).join('')}</span><span>${String(p.multiplier).replace('.', ',')}×</span></div>`).join('')}</div>
          </div>
        </div>
      </div>
      ${gameFooter('Siódemki — automat owocowy')}`;

    const getBet = wireBet(view, 'sl-bet', 'slots');
    const fast = $('#sl-fast');
    fast.checked = store.get('slots.fast', false);
    fast.onchange = () => store.set('slots.fast', fast.checked);
    const btn = $('#sl-spin');
    let spinning = false;

    btn.onclick = async () => {
      if (spinning || !requireLogin()) return;
      spinning = true; btn.disabled = true;
      clearPop($('#sl-stage'));
      $('#reels').classList.remove('win');
      let r;
      try {
        r = await api('/games/slots/spin', { amount: getBet() / 100 });
      } catch (e) {
        toast(e.message, 'err'); spinning = false; btn.disabled = false; return;
      }
      showBalance(r.user.balance - r.payout);
      const reels = $$('#reels .reel');
      const symH = $('.sym', reels[0]).offsetHeight;
      const quick = fast.checked;
      let maxT = 0;
      reels.forEach((reel, i) => {
        const strip = $('.reel-strip', reel);
        const current = $$('.sym', strip).slice(0, 3).map((e) => e.innerHTML);
        const fillers = Array.from({ length: (quick ? 8 : 18) + i * (quick ? 3 : 6) }, () => SYM[randSym()]);
        const final = r.grid[i].map((s) => SYM[s]);
        const all = [...final, ...fillers, ...current];
        strip.style.transition = 'none';
        strip.innerHTML = all.map((h) => `<div class="sym">${h}</div>`).join('');
        const dist = (all.length - 3) * symH;
        strip.style.transform = `translateY(-${dist}px)`;
        void strip.offsetHeight;
        const dur = (quick ? 0.45 : 1.1) + i * (quick ? 0.15 : 0.4);
        maxT = Math.max(maxT, dur);
        strip.style.transition = `transform ${dur}s cubic-bezier(.2,.75,.25,1.05)`;
        strip.style.transform = 'translateY(0)';
      });
      const t = setTimeout(() => {
        reels.forEach((reel, i) => {
          const strip = $('.reel-strip', reel);
          strip.style.transition = 'none';
          strip.innerHTML = r.grid[i].map((s) => `<div class="sym">${SYM[s]}</div>`).join('');
        });
        spinning = false; btn.disabled = false;
        setUser(r.user);
        if (r.won) {
          $('#reels').classList.add('win');
          resultPop($('#sl-stage'), { mult: r.multiplier, payout: r.payout, kind: r.payout > r.bet ? 'win' : 'push' });
        }
        pushRecent($('#sl-stage'), r.won ? `${r.multiplier}×` : '0×', r.payout > r.bet);
      }, maxT * 1000 + 80);
      onLeave(() => clearTimeout(t));
    };
  });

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
          ${betField('d-bet', store.get('bet.dice', 1))}
          <div class="field" style="margin:0"><label>Zakład na</label>
            <div class="seg" id="d-mode"><button data-m="under">Poniżej</button><button data-m="over">Powyżej</button></div></div>
          <div class="profit-line"><span>Wygrana przy trafieniu</span><span id="d-profit"></span></div>
          <button class="btn btn-green btn-lg btn-block" id="d-roll">${I.dice}Rzuć</button>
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
            </div>
            <div class="dice-stats">
              <div class="field" style="margin:0"><label>Mnożnik</label><div class="input-wrap"><input class="input" id="d-mult" type="number" step="0.0001" min="1.0102" max="49.5"><span class="suffix muted" style="font-weight:700">×</span></div></div>
              <div class="field" style="margin:0"><label id="d-tlabel">Próg</label><input class="input" id="d-target" type="number" step="0.01" min="2" max="98"></div>
              <div class="field" style="margin:0"><label>Szansa wygranej</label><div class="input-wrap"><input class="input" id="d-chance" type="number" step="0.01" min="1" max="98"><span class="suffix muted" style="font-weight:700">%</span></div></div>
            </div>
          </div>
        </div>
      </div>
      ${gameFooter('Kości')}`;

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
      const green = 'var(--green-btn)', red = 'var(--red)';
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

    const btn = $('#d-roll');
    let busy = false;
    btn.onclick = async () => {
      if (busy || !requireLogin()) return;
      busy = true; btn.disabled = true;
      try {
        const r = await api('/games/dice/roll', { amount: getBet() / 100, target, mode });
        const m = $('#d-marker');
        m.classList.remove('hidden', 'win', 'lose');
        m.style.left = r.roll + '%';
        m.classList.add(r.won ? 'win' : 'lose');
        $('#d-roll-val').textContent = r.roll.toFixed(2);
        setUser(r.user);
        pushRecent($('#d-stage'), r.roll.toFixed(2), r.won);
      } catch (e) {
        toast(e.message, 'err');
      } finally {
        setTimeout(() => { busy = false; btn.disabled = false; }, 250);
      }
    };
  });

  return { symbolHtml };
})();
