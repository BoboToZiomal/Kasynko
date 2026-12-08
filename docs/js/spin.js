/* Diabełskie Kasyno – „Poker Spin”: szybki turniej Texas Hold'em dla 3 graczy. Przed startem losuje się mnożnik puli
   (×2 … ×1000 wpisowego), zwycięzca zgarnia całość. Puste miejsca zajmują boty. Całą logikę (talia, ruchy botów,
   pule poboczne, rosnące blindy) prowadzi baza (dk_spin_*); tutaj tylko stół i przyciski. */
'use strict';

(() => {
  const { I, api, toast, fmt, amt, esc, $, $$, route, onLeave, setUser, requireLogin, state } = App;
  const G = Games;
  const store = G.store;

  const MULTS = [[2, 75], [3, 15], [5, 7], [10, 2.5], [25, 0.4], [100, 0.09], [1000, 0.01]];
  const ACT = { fold: 'pas', check: 'czeka', call: 'sprawdza', bet: 'stawia', raise: 'podbija do', allin: 'all-in', sb: 'mała ciemna', bb: 'duża ciemna' };
  const STREET = { preflop: 'Przed flopem', flop: 'Flop', turn: 'Turn', river: 'River', done: 'Koniec rozdania' };
  const chips = (n) => Number(n || 0).toLocaleString('pl-PL');
  const multCls = (m) => (m >= 100 ? 'm-top' : m >= 10 ? 'm-hi' : m >= 5 ? 'm-mid' : 'm-lo');

  /** Dwie karty z żetonem – grafika kafelka. */
  function art() {
    return `<svg viewBox="0 0 100 100">
      <g transform="translate(36 46) rotate(-16)"><g class="spa-c1"><rect x="-17" y="-24" width="34" height="48" rx="4" fill="#fff" stroke="#0002"/>
        <text x="-12" y="-11" font-size="10" font-weight="800" fill="#111" font-family="Arial">A</text><text x="0" y="9" font-size="20" text-anchor="middle" fill="#111">♣</text></g></g>
      <g transform="translate(60 42) rotate(12)"><g class="spa-c2"><rect x="-17" y="-24" width="34" height="48" rx="4" fill="#fff" stroke="#0002"/>
        <text x="-12" y="-11" font-size="10" font-weight="800" fill="#d9223f" font-family="Arial">A</text><text x="0" y="9" font-size="20" text-anchor="middle" fill="#d9223f">♦</text></g></g>
      <g transform="translate(66 76)"><g class="spa-chip"><circle r="15" fill="#ffd23d" stroke="#8a5a00" stroke-width="2.5"/>
        <circle r="10.5" fill="none" stroke="#8a5a00" stroke-width="1.5" stroke-dasharray="4 3"/>
        <text y="4.5" font-size="11" font-weight="900" text-anchor="middle" fill="#6a3a00" font-family="Arial">×10</text></g></g></svg>`;
  }

  route('spin', (view) => {
    let alive = true, busy = false, data = null, tableId = store.get('spin.table', null);
    let clockOffset = 0, raf = 0, timer = 0, spunFor = null, lastTurnKey = '', lastBoard = 0, lastHand = 0, finishedSeen = null;
    const now = () => Date.now() + clockOffset;
    onLeave(() => { alive = false; clearTimeout(timer); cancelAnimationFrame(raf); });

    view.innerHTML = `
      <div class="game-shell sp-shell">
        <div class="game-side" id="sp-side"></div>
        <div class="game-stage sp-stage" id="sp-stage">
          <div class="sp-top" id="sp-top"></div>
          <div class="sp-table" id="sp-table">
            <div class="sp-felt"></div><div class="sp-center" id="sp-center"></div>
            <div class="sp-seat" data-pos="0"></div><div class="sp-seat" data-pos="1"></div><div class="sp-seat" data-pos="2"></div>
          </div>
          <div class="sp-actions" id="sp-actions"></div>
          <div class="sp-log" id="sp-log"></div>
        </div>
      </div>
      ${G.gameFooter('Poker Spin', 'spin', ' wpisowego')}`;
    const side = $('#sp-side'), stage = $('#sp-stage');

    async function call(path, body) {
      const sent = Date.now();
      const r = await api(path, body);
      if (r && r.now) clockOffset = r.now - Math.round((sent + Date.now()) / 2);
      if (r && r.user && state.user && (r.user.balance !== state.user.balance || JSON.stringify(r.user.tokens || {}) !== JSON.stringify(state.user.tokens || {}))) setUser(r.user);
      return r;
    }
    function apply(r) {
      if (!alive || !r) return;
      if (r.table) { tableId = r.table.id; store.set('spin.table', tableId); }
      data = r;
      render();
    }
    async function refresh() {
      clearTimeout(timer);
      if (!alive) return;
      if (!document.hidden && !busy) {
        try { apply(await call('/spin/state', { table: tableId })); } catch (e) { /* chwilowy brak połączenia – spróbujemy za chwilę */ }
      }
      const t = data?.table;
      const fast = t && (t.status === 'spinning' || (t.status === 'playing' && t.toAct && !(t.seats.find((s) => s.me)?.seat === t.toAct)));
      if (alive) timer = setTimeout(refresh, !t ? 2500 : fast ? 600 : 900);
    }
    async function act(path, body) {
      if (busy || !requireLogin()) return;
      busy = true;
      try { apply(await call(path, body)); }
      catch (e) { toast(e.message, 'err'); }
      finally { busy = false; }
      if (alive) { clearTimeout(timer); timer = setTimeout(refresh, 400); }
    }

    // ───────── panel boczny ─────────
    function lobbySide(waiting) {
      const list = waiting.length
        ? waiting.map((w) => `<button class="sp-wait" data-b="${w.buyin / 100}"><span>${amt(w.buyin)}</span><span class="sp-dots">${[1, 2, 3].map((i) => `<i class="${i <= w.players ? 'on' : ''}"></i>`).join('')}</span><span class="muted">${w.players}/3</span></button>`).join('')
        : '<div class="dim" style="font-size:13px">Nikt teraz nie czeka – załóż stół, inni mogą dołączyć w ciągu 20 s.</div>';
      side.innerHTML = `
        ${G.betField('sp-bet', store.get('bet.spin', 10))}
        <button class="btn btn-green btn-lg btn-block" id="sp-join">${I.spade}Graj</button>
        <div class="field" style="margin:0"><label>Czekające stoły</label><div class="sp-waits">${list}</div></div>
        <div class="field" style="margin:0"><label>Mnożnik puli (dla zwycięzcy)</label>
          <div class="sp-mults">${MULTS.map(([m, p]) => `<div class="${multCls(m)}"><b>×${m}</b><span>${String(p).replace('.', ',')}%</span></div>`).join('')}</div></div>
        <p class="dim" style="font-size:13px;margin:0">Trzech graczy, po 500 żetonów turniejowych. Przed startem koło losuje mnożnik – zwycięzca turnieju
          dostaje <b>wpisowe × mnożnik</b>, reszta nic. Blindy rosną co 2 minuty, wolne miejsca zajmują boty.</p>`;
      G.wireBet(side, 'sp-bet', 'spin');
      $('#sp-join').onclick = () => {
        const v = Number($('#sp-bet').value) || 0;
        act('/spin/join', { amount: v });
      };
      $$('.sp-wait', side).forEach((b) => (b.onclick = () => { $('#sp-bet').value = b.dataset.b; store.set('bet.spin', +b.dataset.b); act('/spin/join', { amount: +b.dataset.b }); }));
    }
    function waitingSide(t) {
      side.innerHTML = `
        <div class="sp-waitbox"><div class="muted">Czekamy na graczy</div><div class="sp-count" id="sp-count">–</div>
          <div class="dim" style="font-size:13px">Wpisowe ${amt(t.buyin)} · przy stole ${t.seats.length}/3</div></div>
        <button class="btn btn-green btn-block" id="sp-bots">${I.play}Graj z botami teraz</button>
        <button class="btn btn-block" id="sp-leave">${I.left}Wyjdź (zwrot wpisowego)</button>
        <p class="dim" style="font-size:13px;margin:0">Po upływie czasu wolne miejsca zajmą boty i turniej ruszy sam.</p>`;
      $('#sp-bots').onclick = () => act('/spin/bots', {});
      $('#sp-leave').onclick = () => act('/spin/leave', {});
    }
    function playSide(t) {
      const me = t.seats.find((s) => s.me);
      const placeTxt = me?.place ? `<div class="sp-out ${me.place === 1 ? 'win' : ''}">${me.place === 1 ? 'Wygrałeś turniej!' : `Odpadłeś – ${me.place}. miejsce`}</div>` : '';
      const fin = t.status === 'finished', rolling = t.status === 'spinning';
      side.innerHTML = `
        <div class="sp-prize ${rolling ? '' : multCls(t.mult || 2)}"><span class="muted">Pula zwycięzcy</span><b>${rolling ? 'Losowanie…' : t.prize ? amt(t.prize) : '–'}</b>
          <span class="sp-mult">${rolling ? '×?' : t.mult ? `×${t.mult}` : ''}</span><span class="dim">wpisowe ${amt(t.buyin)}</span></div>
        ${placeTxt}
        <div class="sp-info">
          <div><span class="muted">Rozdanie</span><b>${t.handNo || '–'}</b></div>
          <div><span class="muted">Blindy</span><b>${chips(t.sb)}/${chips(t.bb)}</b></div>
          <div><span class="muted">Poziom</span><b>${t.level || 1}</b></div>
          <div><span class="muted">Wyższe blindy za</span><b id="sp-lvl">–</b></div>
        </div>
        ${fin || me?.place ? `<button class="btn btn-green btn-lg btn-block" id="sp-again">${I.spade}${fin ? 'Zagraj ponownie' : 'Nowy turniej'}</button>` : ''}
        ${fin && t.fair?.seed ? `<a class="btn btn-block" href="#/fair?${new URLSearchParams({ game: 'spin', client: t.fair.client, nonce: 0, hash: t.fair.hash, seed: t.fair.seed })}">${I.shield}Sprawdź uczciwość</a>` : ''}
        <p class="dim" style="font-size:13px;margin:0">Hash ziarna: <code style="font-size:11px;word-break:break-all">${esc(t.fair?.hash || '')}</code>
          ${t.fair?.seed ? `<br>Ziarno: <code style="font-size:11px;word-break:break-all">${esc(t.fair.seed)}</code>` : ''}</p>`;
      const again = $('#sp-again');
      if (again) again.onclick = () => { tableId = null; store.set('spin.table', null); finishedSeen = null; data = { ...data, table: null }; render(); refresh(); };
    }

    // ───────── stół ─────────
    function seatHtml(s, t) {
      const turn = t.status === 'playing' && t.toAct === s.seat && t.stage !== 'done';
      const lh = t.stage === 'done' ? (t.lastHand?.seats || []).find((x) => x.seat === s.seat) : null;
      const won = lh && lh.won > 0;
      const cards = (s.cards || []).map((c, i) => G.cardHtml(c, c === '??' ? 'sm' : 'sm' + (won ? ' glow' : ''), 0)).join('');
      const status = s.place ? `${s.place}. miejsce` : s.folded ? 'Pas' : s.allin ? 'All-in' : s.away ? 'Nieobecny' : '';
      return `<div class="sp-seat-in ${s.me ? 'me' : ''} ${turn ? 'turn' : ''} ${s.folded ? 'folded' : ''} ${s.place ? 'out' : ''} ${won ? 'won' : ''}">
        <div class="sp-cards">${cards}</div>
        <div class="sp-plate">
          ${t.button === s.seat && t.status === 'playing' ? '<span class="sp-btn" title="Rozdający">D</span>' : ''}
          <div class="sp-name">${s.bot ? '<span class="sp-bot">BOT</span>' : ''}${esc(s.name)}</div>
          <div class="sp-stack">${chips(s.stack)}</div>
          ${turn ? '<div class="sp-timer"><i></i></div>' : ''}
        </div>
        ${status ? `<div class="sp-status">${status}</div>` : ''}
        ${won ? `<div class="sp-won">+${chips(lh.won)}${lh.hand ? ` · ${esc(lh.hand)}` : ''}</div>` : s.hand ? `<div class="sp-hand">${esc(s.hand)}</div>` : ''}
        ${s.bet > 0 && t.stage !== 'done' ? `<div class="sp-bet"><i></i>${chips(s.bet)}</div>` : ''}
      </div>`;
    }
    function tableHtml(t) {
      const mySeat = t.mySeat || 1;
      const seats = $$('.sp-seat', stage);
      seats.forEach((el) => (el.innerHTML = ''));
      (t.seats || []).forEach((s) => { seats[(s.seat - mySeat + 3) % 3].innerHTML = seatHtml(s, t); });
      // puste miejsca w poczekalni
      if (t.status === 'waiting') seats.forEach((el) => { if (!el.innerHTML) el.innerHTML = '<div class="sp-seat-in empty"><div class="sp-plate"><div class="sp-name dim">Wolne miejsce</div></div></div>'; });
      const center = $('#sp-center');
      if (t.status === 'waiting') {
        center.innerHTML = `<div class="sp-msg">Czekamy na graczy…</div>`;
      } else if (t.status === 'spinning') {
        if (spunFor !== t.id) { spunFor = t.id; center.innerHTML = '<div class="sp-reel"><div class="sp-strip" id="sp-strip"></div><div class="sp-pin"></div></div>'; spinReel(t); }
      } else {
        const board = t.board || [];
        const newCards = board.length > lastBoard && lastHand === t.handNo;
        if (board.length > lastBoard && lastHand === t.handNo) Sound.play('card');
        const html = `<div class="sp-mult-badge ${multCls(t.mult)}">×${t.mult} · ${amt(t.prize)}</div>
          <div class="sp-board">${board.map((c, i) => G.cardHtml(c, i >= lastBoard && newCards ? 'sm deal' : 'sm', (i - lastBoard) * 90)).join('')}${'<div class="pcard sm slot"></div>'.repeat(5 - board.length)}</div>
          <div class="sp-pot">Pula: <b>${chips(t.pot)}</b>${t.stage === 'done' && t.lastHand?.pots?.length > 1 ? ` <span class="dim">(${t.lastHand.pots.map(chips).join(' + ')})</span>` : ''}</div>
          <div class="sp-street">${t.status === 'finished' ? 'Turniej zakończony' : STREET[t.stage] || ''}</div>`;
        center.innerHTML = html;
        lastBoard = board.length; lastHand = t.handNo;
      }
    }

    /** Koło mnożnika: pasek wartości przewija się i staje na wylosowanym mnożniku tuż przed startem gry. */
    function spinReel(t) {
      const strip = $('#sp-strip');
      const pool = MULTS.flatMap(([m, p]) => Array(Math.max(1, Math.round(p))).fill(m));
      const vals = Array.from({ length: 44 }, () => pool[Math.floor(Math.random() * pool.length)]);
      // trochę „prawie” wysokich mnożników obok wyniku – dla emocji
      vals[39] = 10; vals[41] = 25; vals[40] = t.mult;
      strip.innerHTML = vals.map((m) => `<div class="sp-cell ${multCls(m)}">×${m}</div>`).join('');
      const cellW = 84, target = 40;
      const reel = strip.parentElement;
      const end = -(target * cellW - reel.clientWidth / 2 + cellW / 2);
      const dur = Math.max(800, Math.min(5200, t.deadline - now() - 600));
      const t0 = performance.now();
      let lastCell = -1;
      const frame = (ts) => {
        if (!alive || !strip.isConnected) return;
        const f = Math.min(1, (ts - t0) / dur), e = 1 - Math.pow(1 - f, 4);
        strip.style.transform = `translateX(${end * e}px)`;
        const cell = Math.floor((-end * e + reel.clientWidth / 2) / cellW);
        if (cell !== lastCell) { lastCell = cell; if (f < 1) Sound.play('tick', 0.5); }
        if (f < 1) raf = requestAnimationFrame(frame);
        else { strip.children[target]?.classList.add('hit'); Sound.play(t.mult >= 10 ? 'bigwin' : 'bonus'); }
      };
      raf = requestAnimationFrame(frame);
    }

    function actionsHtml(t) {
      const box = $('#sp-actions');
      const a = t.actions;
      if (!a) {
        const me = t.seats?.find((s) => s.me);
        const who = t.seats?.find((s) => s.seat === t.toAct);
        box.innerHTML = t.status === 'playing' && t.stage !== 'done' && who && me && !me.place
          ? `<div class="sp-waitmsg dim">Ruch: <b>${esc(who.name)}</b></div>` : '';
        box.dataset.k = '';
        return;
      }
      const key = `${t.handNo}:${t.stage}:${t.curBet}:${a.toCall}:${a.minRaise}:${a.maxRaise}`;
      if (box.dataset.k === key) return;                // nie przebudowujemy suwaka w trakcie przesuwania
      box.dataset.k = key;
      const pot = t.pot;
      const quick = [['Min', a.minRaise], ['½ puli', t.curBet + Math.floor((pot + a.toCall) / 2)], ['Pula', t.curBet + pot + a.toCall]]
        .filter(([, v]) => v > a.minRaise && v < a.maxRaise);
      box.innerHTML = `
        <div class="sp-actrow">
          <button class="btn btn-red" data-a="fold">Pas</button>
          ${a.canCheck ? '<button class="btn" data-a="check">Czekam</button>' : `<button class="btn btn-blue" data-a="call">Sprawdzam ${chips(a.toCall)}</button>`}
          ${a.canRaise && a.maxRaise > a.minRaise ? `<button class="btn btn-green" data-a="raise" id="sp-rbtn">${t.curBet ? 'Podbijam do' : 'Stawiam'} <b id="sp-rv">${chips(a.minRaise)}</b></button>` : ''}
          ${a.canRaise || a.toCall < a.maxRaise ? `<button class="btn btn-gold" data-a="allin">All-in ${chips(a.maxRaise)}</button>` : ''}
        </div>
        ${a.canRaise && a.maxRaise > a.minRaise ? `<div class="sp-raise">
          <input type="range" id="sp-range" min="${a.minRaise}" max="${a.maxRaise}" step="1" value="${a.minRaise}">
          ${quick.map(([l, v]) => `<button class="ig-btn" data-v="${v}">${l}</button>`).join('')}
        </div>` : ''}`;
      const range = $('#sp-range', box);
      if (range) {
        const upd = () => { $('#sp-rv').textContent = chips(range.value); };
        range.oninput = upd;
        $$('.sp-raise .ig-btn', box).forEach((b) => (b.onclick = () => { range.value = b.dataset.v; upd(); }));
      }
      $$('[data-a]', box).forEach((b) => (b.onclick = () => {
        const action = b.dataset.a;
        Sound.play(action === 'fold' ? 'click' : 'chip');
        box.dataset.k = '';
        box.innerHTML = '';
        act('/spin/action', { action, amount: action === 'raise' ? Number(range?.value || a.minRaise) : null });
      }));
    }

    function logHtml(t) {
      const log = (t.log || []).slice(-8).reverse();
      const name = (seat) => esc(t.seats.find((s) => s.seat === seat)?.name || '?');
      $('#sp-log').innerHTML = log.map((l) => `<div><b>${name(l.seat)}</b> ${ACT[l.a] || l.a}${l.amt != null && l.a !== 'fold' && l.a !== 'check' ? ` ${chips(l.amt)}` : ''}</div>`).join('');
    }

    function topHtml(t) {
      const top = $('#sp-top');
      if (!t) { top.innerHTML = ''; return; }
      top.innerHTML = `<span class="sp-chip-t">Stół #${t.id}</span>${t.status === 'playing' || t.status === 'finished'
        ? `<span>Blindy <b>${chips(t.sb)}/${chips(t.bb)}</b></span><span>Rozdanie <b>${t.handNo}</b></span>` : ''}`;
    }

    function finishPop(t) {
      if (t.status !== 'finished' || finishedSeen === t.id) return;
      finishedSeen = t.id;
      const me = t.seats.find((s) => s.me);
      if (!me) return;
      if (me.place === 1) G.resultPop(stage, { mult: t.mult, payout: t.prize, kind: 'win', note: 'Wygrałeś turniej!' });
      else G.resultPop(stage, { mult: 0, payout: 0, kind: 'lose', note: `${me.place}. miejsce` });
    }

    function render() {
      const t = data?.table;
      stage.classList.toggle('lobby', !t);
      topHtml(t);
      if (!t) {
        lobbySide(data?.waiting || []);
        $$('.sp-seat', stage).forEach((el) => (el.innerHTML = ''));
        $('#sp-center').innerHTML = `<div class="sp-lobby">${art()}<div><b>Poker Spin</b><div class="dim">Wybierz wpisowe i kliknij „Graj”.</div></div></div>`;
        $('#sp-actions').innerHTML = ''; $('#sp-log').innerHTML = '';
        spunFor = null;
        return;
      }
      if (t.status === 'waiting') waitingSide(t); else playSide(t);
      tableHtml(t);
      actionsHtml(t);
      logHtml(t);
      const turnKey = t.actions ? `${t.handNo}:${t.stage}:${t.curBet}` : '';
      if (turnKey && turnKey !== lastTurnKey) Sound.play('myturn');
      lastTurnKey = turnKey;
      finishPop(t);
    }

    // zegar: odliczanie poczekalni, pasek czasu ruchu, czas do wyższych blindów
    const clock = setInterval(() => {
      if (!alive) return clearInterval(clock);
      const t = data?.table;
      if (!t) return;
      const c = $('#sp-count');
      if (c && t.waitUntil) c.textContent = `${Math.max(0, Math.ceil((t.waitUntil - now()) / 1000))} s`;
      const lv = $('#sp-lvl');
      if (lv && t.nextLevelAt && t.status === 'playing') { const s = Math.max(0, Math.ceil((t.nextLevelAt - now()) / 1000)); lv.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
      else if (lv) lv.textContent = '–';
      const bar = $('.sp-timer i', stage);
      if (bar && t.deadline) {
        const left = t.deadline - now(), ws = t.seats.find((s) => s.seat === t.toAct), total = ws?.bot ? 2300 : ws?.away ? 3000 : 20000;
        bar.style.width = `${Math.max(0, Math.min(100, (left / total) * 100))}%`;
        bar.parentElement.classList.toggle('low', left < 5000);
      }
    }, 200);
    onLeave(() => clearInterval(clock));

    if (!state.user) { data = { waiting: [] }; render(); }
    refresh();
  });

  window.Spin = { art };
})();
