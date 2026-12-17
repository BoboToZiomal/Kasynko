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

  /** Awatar gracza: inicjał na kolorowym kółku (kolor z nicku), bot – diabełek. Pierścień odlicza czas ruchu. */
  const AVA = ['#e3264f', '#1475e1', '#13a05a', '#8c3cf0', '#f07a12', '#0fb5ae', '#c99a10', '#d94fa8'];
  const hashStr = (v) => [...String(v)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const IMP = '<svg viewBox="0 0 24 24" class="sp-imp"><path d="M4 2.5c.3 3 1.6 4.8 3.6 5.6M20 2.5c-.3 3-1.6 4.8-3.6 5.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
    + '<circle cx="12" cy="14" r="7.5" fill="currentColor"/><path d="M8.6 12.6l2 .9M15.4 12.6l-2 .9" stroke="#2a0008" stroke-width="1.6" stroke-linecap="round"/>'
    + '<path d="M9.5 16.6q2.5 1.8 5 0" fill="none" stroke="#2a0008" stroke-width="1.4" stroke-linecap="round"/></svg>';
  const RING = 125.66;                                  // obwód pierścienia (r = 20)
  const avatar = (s) => `<div class="sp-ava${s.bot ? ' bot' : ''}" style="--ac:${s.bot ? '#4a0d18' : AVA[hashStr(s.name) % AVA.length]}">
    ${s.bot ? IMP : `<span>${esc((s.name || '?').trim().charAt(0).toUpperCase())}</span>`}<svg class="sp-ring" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20"/></svg></div>`;
  /** Kupka żetonów w puli: liczba i wysokość słupków rośnie z kwotą. */
  function pileHtml(v, bb) {
    const k = v <= 0 ? 3 : Math.min(13, Math.max(2, Math.round(Math.log2(1 + v / Math.max(1, bb)) * 2.4)));
    const cols = [0, 0, 0];
    for (let i = 0; i < k; i++) cols[[1, 0, 2][i % 3]]++;
    return cols.filter(Boolean).map((n) => `<span class="sp-coins">${'<i></i>'.repeat(n)}</span>`).join('');
  }
  /** Napis w dymku po ruchu gracza (ja – pierwsza osoba). */
  function sayText(l, me) {
    const v = l.amt != null ? ` ${chips(l.amt)}` : '';
    const T = me ? { fold: 'Pas', check: 'Czekam', call: 'Sprawdzam', bet: 'Stawiam', raise: 'Podbijam do', allin: 'All-in' }
      : { fold: 'Pas', check: 'Czeka', call: 'Sprawdza', bet: 'Stawia', raise: 'Podbija do', allin: 'All-in' };
    return (T[l.a] || l.a) + (l.a === 'fold' || l.a === 'check' ? '' : v);
  }

  /** Stosik żetonów: im większa kwota (w dużych blindach), tym wyższy. */
  const stackN = (v, bb) => (v <= bb ? 2 : v <= 4 * bb ? 3 : 4);
  const coinStack = (v, bb) => `<span class="sp-coins n${stackN(v, bb)}">${'<i></i>'.repeat(stackN(v, bb))}</span>`;

  route('spin', (view) => {
    let alive = true, busy = false, data = null, tableId = store.get('spin.table', null), mode = '';
    let clockOffset = null, raf = 0, timer = 0, spunFor = null, lastTurnKey = '', finishedSeen = null;
    let prevT = null, doneSeen = '', dealtHand = 0, turn = { key: '', total: 1 }, logSeen = { key: '', n: 0 };
    const shown = {};                                   // stos wyświetlany przy każdym miejscu (animowany)
    const tweens = {};
    const now = () => Date.now() + (clockOffset || 0);
    onLeave(() => { alive = false; clearTimeout(timer); cancelAnimationFrame(raf); Object.values(tweens).forEach(cancelAnimationFrame); });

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
    const side = $('#sp-side'), stage = $('#sp-stage'), tableEl = $('#sp-table'), center = $('#sp-center');
    const seatEls = $$('.sp-seat', stage);
    // oprawa (js/fx/games/spinpk.js): lądowanie mnożnika, korona zwycięzcy, odpadnięcia – tylko prezentacja
    let PK = null;
    if (typeof FX !== 'undefined' && FX.level() !== 'off') {
      FX.game('spinpk').then((m) => { if (m && alive) { PK = m.createSpinFx({ stage, table: tableEl }); stage.fxSpin = PK; } }).catch(() => {});
    }
    onLeave(() => { PK?.dispose(); PK = null; });
    const avaOf = (seat) => $(`.sp-seat-in[data-seat="${seat}"] .sp-ava`, stage);

    /** Wstawia HTML tylko wtedy, gdy treść naprawdę się zmieniła (key = wersja bez animacji). Zwraca true przy zmianie. */
    function put(el, key, html = key) {
      if (el._k === key) return false;
      el._k = key; el.innerHTML = html;
      return true;
    }

    async function call(path, body) {
      const sent = Date.now();
      const r = await api(path, body);
      if (r && r.now) {
        const off = r.now - Math.round((sent + Date.now()) / 2);
        // wygładzanie – pojedyncze wolne odpowiedzi nie szarpią zegarem
        clockOffset = clockOffset === null || Math.abs(off - clockOffset) > 2000 ? off : Math.round(clockOffset * 0.8 + off * 0.2);
      }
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
      const fast = t && (t.status === 'spinning' || (t.status === 'playing' && !(t.toAct && t.seats.find((s) => s.me)?.seat === t.toAct)));
      if (alive) timer = setTimeout(refresh, !t ? 2500 : fast ? 500 : 900);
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
      if (mode !== 'lobby') {                            // pole stawki budujemy raz – odświeżanie nie kasuje wpisanej kwoty
        mode = 'lobby'; side._k = null;
        side.innerHTML = `
          ${G.betField('sp-bet', store.get('bet.spin', 10))}
          <button class="btn btn-green btn-lg btn-block" id="sp-join">${I.spade}Graj</button>
          <div class="field" style="margin:0"><label>Czekające stoły</label><div class="sp-waits" id="sp-waits"></div></div>
          <div class="field" style="margin:0"><label>Mnożnik puli (dla zwycięzcy)</label>
            <div class="sp-mults">${MULTS.map(([m, p]) => `<div class="${multCls(m)}"><b>×${m}</b><span>${String(p).replace('.', ',')}%</span></div>`).join('')}</div></div>
          <p class="dim" style="font-size:13px;margin:0">Trzech graczy, po 500 żetonów turniejowych. Przed startem koło losuje mnożnik – zwycięzca turnieju
            dostaje <b>wpisowe × mnożnik</b>, reszta nic. Blindy rosną co 2 minuty, wolne miejsca zajmują boty.</p>`;
        G.wireBet(side, 'sp-bet', 'spin');
        $('#sp-join').onclick = () => act('/spin/join', { amount: Number($('#sp-bet').value) || 0 });
        $('#sp-waits').onclick = (e) => {
          const b = e.target.closest('.sp-wait');
          if (!b) return;
          $('#sp-bet').value = b.dataset.b; store.set('bet.spin', +b.dataset.b);
          act('/spin/join', { amount: +b.dataset.b });
        };
      }
      put($('#sp-waits'), waiting.length
        ? waiting.map((w) => `<button class="sp-wait" data-b="${w.buyin / 100}"><span>${amt(w.buyin)}</span><span class="sp-dots">${[1, 2, 3].map((i) => `<i class="${i <= w.players ? 'on' : ''}"></i>`).join('')}</span><span class="muted">${w.players}/3</span></button>`).join('')
        : '<div class="dim" style="font-size:13px">Nikt teraz nie czeka – załóż stół, inni mogą dołączyć w ciągu 20 s.</div>');
    }
    function waitingSide(t) {
      mode = 'wait';
      if (put(side, `
        <div class="sp-waitbox"><div class="muted">Czekamy na graczy</div><div class="sp-count" id="sp-count"></div>
          <div class="dim" style="font-size:13px">Wpisowe ${amt(t.buyin)} · przy stole ${t.seats.length}/3</div></div>
        <button class="btn btn-green btn-block" id="sp-bots">${I.play}Graj z botami teraz</button>
        <button class="btn btn-block" id="sp-leave">${I.left}Wyjdź (zwrot wpisowego)</button>
        <p class="dim" style="font-size:13px;margin:0">Po upływie czasu wolne miejsca zajmą boty i turniej ruszy sam.</p>`)) {
        $('#sp-count').textContent = clockText(t).count;
        $('#sp-bots').onclick = () => act('/spin/bots', {});
        $('#sp-leave').onclick = () => act('/spin/leave', {});
      }
    }
    function playSide(t) {
      mode = 'play';
      const me = t.seats.find((s) => s.me);
      const placeTxt = me?.place ? `<div class="sp-out ${me.place === 1 ? 'win' : ''}">${me.place === 1 ? 'Wygrałeś turniej!' : `Odpadłeś – ${me.place}. miejsce`}</div>` : '';
      const fin = t.status === 'finished', rolling = t.status === 'spinning';
      const html = `
        <div class="sp-prize ${rolling ? '' : multCls(t.mult || 2)}"><span class="muted">Pula zwycięzcy</span><b>${rolling ? 'Losowanie…' : t.prize ? amt(t.prize) : '–'}</b>
          <span class="sp-mult">${rolling ? '×?' : t.mult ? `×${t.mult}` : ''}</span><span class="dim">wpisowe ${amt(t.buyin)}</span></div>
        ${placeTxt}
        <div class="sp-info">
          <div><span class="muted">Rozdanie</span><b>${t.handNo || '–'}</b></div>
          <div><span class="muted">Blindy</span><b>${chips(t.sb)}/${chips(t.bb)}</b></div>
          <div><span class="muted">Poziom</span><b>${t.level || 1}</b></div>
          <div><span class="muted">Wyższe blindy za</span><b id="sp-lvl"></b></div>
        </div>
        ${fin || me?.place ? `<button class="btn btn-green btn-lg btn-block" id="sp-again">${I.spade}${fin ? 'Zagraj ponownie' : 'Nowy turniej'}</button>` : ''}
        ${fin && t.fair?.seed ? `<a class="btn btn-block" href="#/fair?${new URLSearchParams({ game: 'spin', client: t.fair.client, nonce: 0, hash: t.fair.hash, seed: t.fair.seed })}">${I.shield}Sprawdź uczciwość</a>` : ''}
        <p class="dim" style="font-size:13px;margin:0">Hash ziarna: <code style="font-size:11px;word-break:break-all">${esc(t.fair?.hash || '')}</code>
          ${t.fair?.seed ? `<br>Ziarno: <code style="font-size:11px;word-break:break-all">${esc(t.fair.seed)}</code>` : ''}</p>`;
      if (put(side, html)) {
        $('#sp-lvl').textContent = clockText(t).lvl;     // od razu właściwa wartość, bez mignięcia „–”
        const again = $('#sp-again');
        if (again) again.onclick = () => { tableId = null; store.set('spin.table', null); finishedSeen = null; prevT = null; data = { ...data, table: null }; render(); refresh(); };
      }
    }

    // ───────── stół ─────────
    const posOf = (seat, t) => (seat - (t.mySeat || 1) + 3) % 3;
    const seatEl = (seat, t) => seatEls[posOf(seat, t)];

    /** Miejsce przy stole. anim: { deal: [opóźnienia], flip: bool } – tylko w wersji wstawianej, klucz jest bez animacji. */
    function seatHtml(s, t, anim) {
      const isTurn = t.status === 'playing' && t.toAct === s.seat && t.stage !== 'done';
      const lh = t.stage === 'done' ? (t.lastHand?.seats || []).find((x) => x.seat === s.seat) : null;
      const won = lh && lh.won > 0;
      const cards = (s.cards || []).map((c, k) => {
        let cls = 'sm' + (won && c !== '??' ? ' glow' : '');
        let style = '';
        if (anim?.deal) { cls += ' sp-deal'; style = ` style="animation-delay:${anim.deal[k]}ms"`; }
        else if (anim?.flip && c !== '??') { cls += ' sp-flip'; style = ` style="animation-delay:${k * 260}ms"`; }
        return G.cardHtml(c, cls, 0).replace('<div class="pcard', `<div${style} class="pcard`);
      }).join('');
      const status = s.place === 1 ? 'Zwycięzca turnieju' : s.place ? `${s.place}. miejsce` : s.folded ? 'Pas' : s.allin ? 'All-in' : s.away ? 'Nieobecny' : '';
      return `<div class="sp-seat-in ${s.me ? 'me' : ''} ${isTurn ? 'turn' : ''} ${s.folded ? 'folded' : ''} ${s.place > 1 ? 'out' : ''} ${s.place === 1 ? 'champ' : ''} ${won ? 'won' : ''}" data-seat="${s.seat}">
        <div class="sp-cards">${cards}</div>
        <div class="sp-plate">
          ${t.button === s.seat && t.status === 'playing' ? '<span class="sp-btn" title="Rozdający">D</span>' : ''}
          ${avatar(s)}
          <div class="sp-pinfo">
            <div class="sp-name">${s.bot ? '<span class="sp-bot">BOT</span>' : ''}${esc(s.name)}</div>
            <div class="sp-stack"><span class="sp-coin"></span><span class="sp-sv">%SV%</span><span class="sp-bb">%BB%</span></div>
          </div>
          ${isTurn ? '<div class="sp-timer"><i></i></div>' : ''}
        </div>
        ${status ? `<div class="sp-status">${status}</div>` : ''}
        ${won ? `<div class="sp-won">+${chips(lh.won)}${lh.hand ? ` · ${esc(lh.hand)}` : ''}</div>` : s.hand ? `<div class="sp-hand">${esc(s.hand)}</div>` : ''}
        ${s.bet > 0 && t.stage !== 'done' ? `<div class="sp-bet${anim?.bet ? ' in' : ''}">${coinStack(s.bet, t.bb)}<b>${chips(s.bet)}</b></div>` : ''}
      </div>`;
    }
    const bbTxt = (v, t) => (t.bb ? `${(Math.round((v / t.bb) * 10) / 10).toString().replace('.', ',')} BB` : '');
    const fillStack = (html, v, t) => html.replace('%SV%', chips(v)).replace('%BB%', bbTxt(v, t));

    /** Płynne „przeliczanie” stosu do nowej wartości. */
    function tweenStack(seat, to, t, delay = 0) {
      cancelAnimationFrame(tweens[seat]);
      const from = shown[seat] ?? to;
      if (from === to) { shown[seat] = to; return; }
      const t0 = performance.now() + delay, dur = 1000;
      const step = (ts) => {
        if (!alive) return;
        const f = Math.max(0, Math.min(1, (ts - t0) / dur)), e = 1 - Math.pow(1 - f, 3);
        const v = Math.round(from + (to - from) * e);
        shown[seat] = v;
        const el = $(`.sp-seat-in[data-seat="${seat}"]`, stage);
        if (el) {
          $('.sp-sv', el).textContent = chips(v); $('.sp-bb', el).textContent = bbTxt(v, t);
          el.classList.toggle('gain', to > from && f > 0 && f < 1);
        }
        if (f < 1) tweens[seat] = requestAnimationFrame(step);
      };
      tweens[seat] = requestAnimationFrame(step);
    }

    /** Żeton (stosik z kwotą) przelatujący między dwoma punktami stołu. */
    function fly(fromEl, toEl, amount, t, delay = 0) {
      if (!fromEl || !toEl) return;
      const base = tableEl.getBoundingClientRect(), a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
      const el = document.createElement('div');
      el.className = 'sp-fly' + (amount ? '' : ' bare');
      el.innerHTML = `${coinStack(amount || t.bb * 2, t.bb)}${amount ? `<b>${chips(amount)}</b>` : ''}`;
      el.style.left = `${a.left - base.left + a.width / 2}px`; el.style.top = `${a.top - base.top + a.height / 2}px`;
      tableEl.append(el);
      const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
      const anim = el.animate([
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.55}px), calc(-50% + ${dy * 0.55 - 18}px)) scale(1.08)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.8)`, opacity: 0.2 },
      ], { duration: 820, delay, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'both' });
      anim.onfinish = () => el.remove();
      setTimeout(() => el.remove(), delay + 1200);
    }

    /** Środek stołu (wspólne karty) we współrzędnych ekranu. */
    const tableMid = () => { const r = ($('#sp-board') || center).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    /** Karty spasowanego gracza odlatują zakryte na środek stołu. */
    function muck(rects) {
      const base = tableEl.getBoundingClientRect(), [mx, my] = tableMid();
      rects.forEach((r, i) => {
        const el = document.createElement('div');
        el.className = 'pcard sm back sp-muck';
        el.style.cssText = `left:${r.left - base.left}px;top:${r.top - base.top}px;width:${r.width}px;height:${r.height}px`;
        tableEl.append(el);
        const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
        const an = el.animate([
          { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
          { transform: `translate(${dx * 0.85}px, ${dy * 0.85}px) rotate(${i ? 160 : -140}deg) scale(.7)`, opacity: 0.9, offset: 0.75 },
          { transform: `translate(${dx}px, ${dy}px) rotate(${i ? 200 : -180}deg) scale(.55)`, opacity: 0 },
        ], { duration: 780, delay: i * 90, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' });
        an.onfinish = () => el.remove();
        setTimeout(() => el.remove(), 1500);
      });
    }
    /** Dymek z ruchem gracza obok jego tabliczki. */
    function say(seat, l, t) {
      const plate = $(`.sp-seat-in[data-seat="${seat}"] .sp-plate`, stage);
      if (!plate) return;
      $$(`.sp-say[data-seat="${seat}"]`, tableEl).forEach((e) => e.remove());
      const base = tableEl.getBoundingClientRect(), r = plate.getBoundingClientRect(), pos = posOf(seat, t);
      const el = document.createElement('div');
      const kind = l.a === 'raise' || l.a === 'bet' ? 'raise' : l.a;
      const up = pos !== 0 && base.width < 560;           // wąski stół: dymek rywala nad jego tabliczką
      el.className = `sp-say k-${kind} ${up ? 'up' : pos === 1 ? 'right' : 'left'}`;
      el.dataset.seat = seat;
      el.textContent = sayText(l, t.seats.find((x) => x.seat === seat)?.me);
      if (up) { el.style.top = `${r.top - base.top - 8}px`; el.style.left = `${r.left - base.left + r.width / 2}px`; } else {
        el.style.top = `${r.top - base.top + r.height / 2}px`;
        if (pos === 1) el.style.left = `${r.right - base.left + 10}px`; else el.style.right = `${base.right - r.left + 10}px`;
      }
      tableEl.append(el);
      setTimeout(() => el.classList.add('out'), 2600);
      setTimeout(() => el.remove(), 3300);
    }
    /** Nowe wpisy w dzienniku rozdania → dymki (bez ciemnych; przy wejściu na stół nie odtwarzamy starych). */
    function bubbles(t) {
      const log = t.log || [], key = `${t.id}:${t.handNo}`;
      if (logSeen.key !== key) logSeen = { key, n: !prevT || prevT.id !== t.id ? log.length : 0 };
      const fresh = log.slice(logSeen.n);
      logSeen.n = log.length;
      const last = new Map();
      fresh.forEach((l) => { if (l.a !== 'sb' && l.a !== 'bb') last.set(l.seat, l); });
      last.forEach((l, seat) => say(seat, l, t));
    }

    function renderSeats(t) {
      const newHand = t.status === 'playing' && t.handNo && t.handNo !== dealtHand && (t.seats || []).some((s) => (s.cards || []).length);
      const used = new Set();
      (t.seats || []).forEach((s) => {
        const el = seatEl(s.seat, t);
        used.add(el);
        const prev = prevT?.seats?.find((x) => x.seat === s.seat);
        let anim = null;
        if (newHand && (s.cards || []).length) {
          const dealt = t.seats.filter((x) => (x.cards || []).length).sort((x, y) => ((x.seat - t.button + 2) % 3) - ((y.seat - t.button + 2) % 3));
          const order = dealt.findIndex((x) => x.seat === s.seat), n = dealt.length;
          anim = { deal: [250 + order * 260, 250 + (n + order) * 260] };
        } else if (prev && prevT.handNo === t.handNo && (prev.cards || []).includes('??') && (s.cards || []).length && !s.cards.includes('??')) anim = { flip: true };
        // żeton zakładu „wskakuje” tylko przy nowej/zmienionej stawce, nie przy każdym przerysowaniu miejsca
        if (s.bet > 0 && (!prev || prev.bet !== s.bet || prevT.handNo !== t.handNo)) anim = { ...anim, bet: true };
        const folding = prev && prevT.handNo === t.handNo && !prev.folded && s.folded && !s.me;
        const old = folding ? $$('.sp-cards .pcard', el).map((c) => c.getBoundingClientRect()) : null;
        const key = seatHtml(s, t, null);
        if (put(el, key, seatHtml(s, t, anim))) {
          el.innerHTML = fillStack(el.innerHTML, shown[s.seat] ?? s.stack, t);
          if (anim?.deal) {                              // karty lecą ze środka stołu (offset* – bez transformacji animacji)
            const [mx, my] = tableMid();
            $$('.sp-deal', el).forEach((c) => {
              const pr = c.offsetParent.getBoundingClientRect();
              c.style.setProperty('--fx', `${mx - (pr.left + c.offsetLeft + c.offsetWidth / 2)}px`);
              c.style.setProperty('--fy', `${my - (pr.top + c.offsetTop + c.offsetHeight / 2)}px`);
            });
          }
          if (old && old.length) { muck(old); Sound.play('card'); }
        }
      });
      if (newHand) { dealtHand = t.handNo; Sound.play('card'); }
      seatEls.forEach((el) => { if (!used.has(el)) put(el, t.status === 'waiting' ? '<div class="sp-seat-in empty"><div class="sp-plate"><div class="sp-name dim">Wolne miejsce</div></div></div>' : ''); });
    }

    /** Środek stołu: plakietka mnożnika, wspólne karty (dokładane, nie przebudowywane), pula. */
    function renderCenter(t) {
      if (t.status === 'waiting') { put(center, '<div class="sp-msg">Czekamy na graczy…</div>'); return; }
      if (t.status === 'spinning') {
        if (spunFor !== t.id) { spunFor = t.id; put(center, `reel${t.id}`, '<div class="sp-reel"><div class="sp-strip" id="sp-strip"></div><div class="sp-pin"></div></div>'); spinReel(t); }
        return;
      }
      if (put(center, `board${t.id}`, `<div class="sp-mult-badge ${multCls(t.mult)}">×${t.mult} · ${amt(t.prize)}</div>
          <div class="sp-board" id="sp-board"></div>
          <div class="sp-pot" id="sp-pot"><span class="sp-pile" id="sp-pile"></span><span>Pula</span><b id="sp-potv">0</b></div>
          <div class="sp-street" id="sp-street"></div><div class="sp-banner" id="sp-banner"></div>`)) center._board = [];
      const board = t.board || [], boardEl = $('#sp-board');
      const old = center._board || [];
      const same = center._hand === t.handNo && board.length >= old.length && old.every((c, i) => c === board[i]);
      if (!same) {
        boardEl.innerHTML = board.map((c) => G.cardHtml(c, 'sm')).join('') + '<div class="pcard sm slot"></div>'.repeat(5 - board.length);
      } else if (board.length > old.length) {
        const slots = $$('.slot', boardEl);
        const hadBets = (prevT?.seats || []).some((x) => x.bet > 0) && prevT.handNo === t.handNo;
        const d0 = hadBets ? 650 : 150;                // najpierw żetony z ulicy lecą do puli, potem karty – jedna po drugiej
        board.slice(old.length).forEach((c, i) => {
          const tmp = document.createElement('div');
          tmp.innerHTML = G.cardHtml(c, 'sm sp-boardin');
          const card = tmp.firstElementChild;
          card.style.animationDelay = `${d0 + i * 380}ms`;
          slots[i]?.replaceWith(card);
          setTimeout(() => { if (alive) Sound.play('card'); }, d0 + i * 380);
        });
        if (STREET[t.stage] && t.stage !== 'preflop' && t.stage !== 'done') streetPop(STREET[t.stage], d0);
      }
      center._board = board.slice(); center._hand = t.handNo;
      // pula na środku = żetony już zebrane (bez zakładów z bieżącej ulicy, które leżą jeszcze przed graczami)
      const street = (t.seats || []).reduce((a, s) => a + (t.stage === 'done' ? 0 : s.bet || 0), 0);
      const potV = t.pot - street;
      const pv = $('#sp-potv');
      if (pv.textContent !== chips(potV)) {
        pv.textContent = chips(potV); $('#sp-pile').innerHTML = pileHtml(potV, t.bb);
        $('#sp-pot').classList.remove('bump'); void pv.offsetWidth; $('#sp-pot').classList.add('bump');
      }
      // koniec rozdania: kto wygrał i jakim układem
      const ws = t.stage === 'done' ? (t.lastHand?.seats || []).filter((x) => x.won > 0) : [];
      const wtxt = ws.map((x) => `<div><b>${esc(t.seats.find((q) => q.seat === x.seat)?.name || '?')}</b> wygrywa <span class="sp-bw">+${chips(x.won)}</span>${x.hand ? ` · <small>${esc(x.hand)}</small>` : ''}</div>`).join('');
      put($('#sp-banner'), `${t.handNo}:${wtxt}`, wtxt ? `<div class="sp-ban-in">${wtxt}</div>` : '');
      $('#sp-pot').classList.toggle('empty', potV <= 0);
      if (t.stage !== 'done') $('#sp-pot').classList.remove('paid');
      const sideTxt = t.stage === 'done' && t.lastHand?.pots?.length > 1 ? ` · pule ${t.lastHand.pots.map(chips).join(' + ')}` : '';
      $('#sp-street').textContent = (t.status === 'finished' ? 'Turniej zakończony' : STREET[t.stage] || '') + sideTxt;
    }

    /** Nazwa nowej ulicy na środku stołu – pojawia się raz i łagodnie znika. */
    function streetPop(txt, delay) {
      $$('.sp-streetpop', tableEl).forEach((e) => e.remove());
      const el = document.createElement('div');
      el.className = 'sp-streetpop'; el.textContent = txt; el.style.animationDelay = `${Math.max(0, delay - 200)}ms`;
      tableEl.append(el);
      setTimeout(() => el.remove(), delay + 1800);
    }
    /** Żeton rozdającego przejeżdża płynnie do nowego gracza (zamiast przeskakiwać). */
    function moveButton(from) {
      const btn = $('.sp-btn', stage);
      if (!from || !btn) return;
      const r = btn.getBoundingClientRect(), dx = from.left - r.left, dy = from.top - r.top;
      if (Math.abs(dx) + Math.abs(dy) < 4) return;
      btn.classList.add('moving');
      const an = btn.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: 900, easing: 'cubic-bezier(.45,0,.25,1)' });
      an.onfinish = () => btn.classList.remove('moving');
    }
    /** Ruch żetonów: zakłady do puli po każdej ulicy, pula do zwycięzców na końcu rozdania. Stosy liczą się płynnie. */
    function animateChips(t, prevBets) {
      const pot = $('#sp-pot');
      const sameHand = prevT && prevT.handNo === t.handNo;
      const streetOver = sameHand && (prevT.stage !== t.stage);
      let delay = 0;
      if (streetOver && pot) {
        prevBets.forEach(({ rect }) => {
          const ghost = document.createElement('div');
          const base = tableEl.getBoundingClientRect();
          ghost.style.cssText = `position:absolute;left:${rect.left - base.left}px;top:${rect.top - base.top}px;width:${rect.width}px;height:${rect.height}px`;
          tableEl.append(ghost);
          fly(ghost, pot, 0, t);                       // same żetony – kwota jest już w puli
          ghost.remove();
        });
        if (prevBets.length) { Sound.play('chip'); delay = 700; }
      }
      const doneKey = `${t.id}:${t.handNo}`;
      const winners = new Set();
      if (t.stage === 'done' && doneSeen !== doneKey && pot) {
        doneSeen = doneKey;
        (t.lastHand?.seats || []).filter((x) => x.won > 0).forEach((x, i) => {
          winners.add(x.seat);
          const plate = $(`.sp-seat-in[data-seat="${x.seat}"] .sp-plate`, stage);
          setTimeout(() => { if (alive) { fly(pot, plate, x.won, t); Sound.play(t.lastHand.showdown ? 'win' : 'chip'); } }, delay + (t.lastHand.showdown ? 900 : 400) + i * 250);
        });
        if (winners.size) setTimeout(() => pot?.classList.add('paid'), delay + (t.lastHand.showdown ? 1300 : 800));
      }
      (t.seats || []).forEach((s) => tweenStack(s.seat, s.stack, t, winners.has(s.seat) ? delay + (t.lastHand?.showdown ? 1500 : 1000) : 0));
    }

    /** Koło mnożnika: pasek wartości przewija się i staje na wylosowanym mnożniku tuż przed startem gry. */
    function spinReel(t) {
      const strip = $('#sp-strip');
      const pool = MULTS.flatMap(([m, p]) => Array(Math.max(1, Math.round(p))).fill(m));
      const vals = Array.from({ length: 44 }, () => pool[Math.floor(Math.random() * pool.length)]);
      vals[39] = 10; vals[41] = 25; vals[40] = t.mult;     // „prawie” wysokie mnożniki obok wyniku – dla emocji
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
        strip.style.transform = `translate3d(${end * e}px,0,0)`;
        const cell = Math.floor((-end * e + reel.clientWidth / 2) / cellW);
        if (cell !== lastCell) { lastCell = cell; if (f < 1) Sound.play('tick', 0.5); }
        if (f < 1) requestAnimationFrame(frame);
        else {
          strip.children[target]?.classList.add('hit'); reel.classList.add('done', multCls(t.mult));
          Sound.play(t.mult >= 10 ? 'bigwin' : 'bonus');
          if (PK) PK.reel(reel, t.mult);
          else if (t.mult >= 5 && typeof Social !== 'undefined' && Social.confetti) {
            const r = reel.getBoundingClientRect();
            Social.confetti(r.left + r.width / 2, r.top + r.height / 2, t.mult >= 100 ? 160 : t.mult >= 10 ? 100 : 50);
          }
        }
      };
      requestAnimationFrame(frame);
    }

    function actionsHtml(t) {
      const box = $('#sp-actions');
      const a = t.actions;
      if (!a) {
        const me = t.seats?.find((s) => s.me);
        const who = t.seats?.find((s) => s.seat === t.toAct);
        put(box, t.status === 'playing' && t.stage !== 'done' && who && me && !me.place
          ? `<div class="sp-waitmsg dim">${who.bot ? `<b>${esc(who.name)}</b> zastanawia się…` : `Ruch: <b>${esc(who.name)}</b>`}</div>` : '');
        return;
      }
      const pot = t.pot;
      const quick = [['Min', a.minRaise], ['½ puli', t.curBet + Math.floor((pot + a.toCall) / 2)], ['Pula', t.curBet + pot + a.toCall]]
        .filter(([, v]) => v > a.minRaise && v < a.maxRaise);
      // przebudowa tylko przy nowej decyzji – suwak nie skacze w trakcie przesuwania
      if (!put(box, `${t.handNo}:${t.stage}:${t.curBet}:${a.toCall}:${a.minRaise}:${a.maxRaise}`, `
        <div class="sp-actrow">
          <button class="btn btn-red" data-a="fold">Pas</button>
          ${a.canCheck ? '<button class="btn" data-a="check">Czekam</button>' : `<button class="btn sp-call" data-a="call">Sprawdzam ${chips(a.toCall)}</button>`}
          ${a.canRaise && a.maxRaise > a.minRaise ? `<button class="btn btn-green" data-a="raise" id="sp-rbtn">${t.curBet ? 'Podbijam do' : 'Stawiam'} <b id="sp-rv">${chips(a.minRaise)}</b></button>` : ''}
          ${a.canRaise || a.toCall < a.maxRaise ? `<button class="btn btn-gold" data-a="allin">All-in ${chips(a.maxRaise)}</button>` : ''}
        </div>
        ${a.canRaise && a.maxRaise > a.minRaise ? `<div class="sp-raise">
          <input type="range" id="sp-range" min="${a.minRaise}" max="${a.maxRaise}" step="1" value="${a.minRaise}">
          ${quick.map(([l, v]) => `<button class="ig-btn" data-v="${v}">${l}</button>`).join('')}
        </div>` : ''}`)) return;
      const range = $('#sp-range', box);
      if (range) {
        const upd = () => { $('#sp-rv').textContent = chips(range.value); };
        range.oninput = upd;
        $$('.sp-raise .ig-btn', box).forEach((b) => (b.onclick = () => { range.value = b.dataset.v; upd(); }));
      }
      $$('[data-a]', box).forEach((b) => (b.onclick = () => {
        const action = b.dataset.a;
        Sound.play(action === 'fold' ? 'click' : 'chip');
        const amount = action === 'raise' ? Number(range?.value || a.minRaise) : null;
        put(box, '');
        act('/spin/action', { action, amount });
      }));
    }

    function logHtml(t) {
      const log = (t.log || []).slice(-8).reverse();
      const name = (seat) => esc(t.seats.find((s) => s.seat === seat)?.name || '?');
      put($('#sp-log'), log.map((l) => `<div><b>${name(l.seat)}</b> ${ACT[l.a] || l.a}${l.amt != null && l.a !== 'fold' && l.a !== 'check' ? ` ${chips(l.amt)}` : ''}</div>`).join(''));
    }

    function topHtml(t) {
      put($('#sp-top'), !t ? '' : `<span class="sp-chip-t">Stół #${t.id}</span>${t.status === 'playing' || t.status === 'finished'
        ? `<span>Blindy <b>${chips(t.sb)}/${chips(t.bb)}</b></span><span>Rozdanie <b>${t.handNo}</b></span>` : ''}`);
    }

    function finishPop(t) {
      if (t.status !== 'finished' || finishedSeen === t.id) return;
      finishedSeen = t.id;
      const me = t.seats.find((s) => s.me);
      const champ = t.seats.find((s) => s.place === 1);
      if (champ) setTimeout(() => { if (alive) PK?.champion(avaOf(champ.seat), { me: !!champ.me }); }, 700);
      if (!me) return;
      setTimeout(() => {
        if (!alive) return;
        if (me.place === 1) G.resultPop(stage, { mult: t.mult, payout: t.prize, bet: t.buyin ?? null, kind: 'win', note: 'Wygrałeś turniej!' });
        else G.resultPop(stage, { mult: 0, payout: 0, kind: 'lose', note: `${me.place}. miejsce` });
      }, 1800);
    }

    function render() {
      const t = data?.table;
      stage.classList.toggle('lobby', !t);
      topHtml(t);
      if (!t) {
        lobbySide(data?.waiting || []);
        seatEls.forEach((el) => put(el, ''));
        put(center, `<div class="sp-lobby">${art()}<div><b>Poker Spin</b><div class="dim">Wybierz wpisowe i kliknij „Graj”.</div></div></div>`);
        put($('#sp-actions'), ''); put($('#sp-log'), '');
        spunFor = null; prevT = null; PK?.reset();
        return;
      }
      if (t.status === 'waiting') waitingSide(t); else playSide(t);
      // pozycje zakładów sprzed odświeżenia – z nich żetony polecą do puli
      const btnFrom = $('.sp-btn', stage)?.getBoundingClientRect();
      const prevBets = $$('.sp-bet', stage).map((b) => ({ rect: b.getBoundingClientRect(), amount: Number(b.querySelector('b').textContent.replace(/\D/g, '')) }));
      if (prevT && prevT.id !== t.id) { Object.keys(shown).forEach((k) => delete shown[k]); dealtHand = 0; }
      renderCenter(t);
      renderSeats(t);
      if (prevT && prevT.id === t.id) {
        for (const s of t.seats || []) {
          const was = prevT.seats?.find((x) => x.seat === s.seat);
          if (s.place > 1 && was && !was.place) PK?.eliminated(avaOf(s.seat));
        }
      }
      if (prevT && prevT.id !== t.id) PK?.reset();
      if (prevT && prevT.id === t.id && prevT.button !== t.button) moveButton(btnFrom);
      if (t.status === 'playing') bubbles(t);
      if (t.status === 'playing' || t.status === 'finished') animateChips(t, prevBets);
      else (t.seats || []).forEach((s) => (shown[s.seat] = s.stack));
      actionsHtml(t);
      logHtml(t);
      const turnKey = t.actions ? `${t.handNo}:${t.stage}:${t.curBet}` : '';
      if (turnKey && turnKey !== lastTurnKey) Sound.play('myturn');
      lastTurnKey = turnKey;
      finishPop(t);
      prevT = t;
      tick();
    }

    // ───────── zegar (płynnie, w każdej klatce): pasek ruchu, odliczanie poczekalni, czas do wyższych blindów ─────────
    function clockText(t) {
      const c = t.waitUntil ? `${Math.max(0, Math.ceil((t.waitUntil - now()) / 1000))} s` : '–';
      let lvl = '–';
      if (t.nextLevelAt && t.status === 'playing') { const s = Math.max(0, Math.ceil((t.nextLevelAt - now()) / 1000)); lvl = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
      return { count: c, lvl };
    }
    function tick() {
      const t = data?.table;
      if (!t) return;
      const txt = clockText(t);
      const c = $('#sp-count'); if (c && c.textContent !== txt.count) c.textContent = txt.count;
      const lv = $('#sp-lvl'); if (lv && lv.textContent !== txt.lvl) lv.textContent = txt.lvl;
      const bar = $('.sp-timer i', stage);
      if (bar && t.deadline) {
        const ws = t.seats.find((s) => s.seat === t.toAct);
        // długość ruchu ustalamy raz na ruch (dla bota: od chwili, gdy go zobaczyliśmy) – pasek tylko maleje, nigdy nie skacze
        const key = `${t.deadline}:${t.toAct}`;
        if (turn.key !== key) turn = { key, total: ws && !ws.bot ? (ws.away ? 3000 : 20000) : Math.max(400, t.deadline - now()) };
        const left = t.deadline - now(), f = Math.max(0, Math.min(1, left / turn.total));
        bar.style.transform = `scaleX(${f})`;
        bar.parentElement.classList.toggle('low', !ws?.bot && left < 5000);
        const ring = $('.sp-seat-in.turn .sp-ring', stage);
        if (ring) { ring.firstElementChild.style.strokeDashoffset = String(RING * (1 - f)); ring.classList.toggle('low', !ws?.bot && left < 5000); }
      }
    }
    const loop = () => { if (!alive) return; tick(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);

    if (!state.user) { data = { waiting: [] }; render(); }
    refresh();
  });

  window.Spin = { art };
})();
