/* Diabełskie Kasyno – Piekielny Wyścig (#/race): sześć szkieletów koni, jeden bieg dla wszystkich graczy.
   Rundę prowadzi baza (45 s: zakłady 0–20 s, bramki 20–23 s, bieg 23–39 s, podium 39–45 s). Kolejność na mecie
   i ziarno animacji przychodzą z serwera dopiero po zamknięciu zakładów; przebieg liczy sim.js z tych danych
   i z czasu serwera, więc każdy widzi ten sam bieg w tej samej chwili. Saldo w nagłówku zmienia się dopiero po mecie. */
'use strict';

(() => {
  const { I, toast, fmt, amt, esc, nk, $, $$, route, onLeave, requireLogin, state } = App;
  const G = Games;
  const L = window.Live;
  const T = { BET: 20000, GATES: 3000, RACE: 16000, CYCLE: 45000 };
  const RACE_START = T.BET + T.GATES, PODIUM_START = RACE_START + T.RACE;
  const SILK = { 1: '#d01830', 2: '#ff7a1a', 3: '#9a4a22', 4: '#4fd13a', 5: '#3aa0ff', 6: '#e2b01a' };
  const TAG = { 1: 'faworyt', 2: 'ognisty', 3: 'w łańcuchach', 4: 'zielona zaraza', 5: 'lodowy', 6: 'na trzech nogach' };
  const TYPES = {
    win: { label: 'Zwycięzca', short: 'zwycięzca', hint: 'Wybrany koń musi wygrać bieg.' },
    place: { label: 'Dwójka', short: 'dwójka', hint: 'Wybrany koń musi skończyć na 1. albo 2. miejscu.' },
    exacta: { label: 'Kolejność', short: 'kolejność 1-2', hint: 'Wybierz pierwszego, potem drugiego konia – muszą przybiec dokładnie w tej kolejności.' },
  };
  const x2 = (m) => Number(m).toFixed(2).replace('.', ',') + '×';
  /** Mnożnik „kolejność 1-2” – ten sam wzór co kasyno.race_mult (wagi całkowite, zaokrąglenie w dół do 0,01). */
  const exMult = (w1, w2) => Math.floor((9700 * (100 - w1)) / (w1 * w2)) / 100;
  const reqId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  route('race', (view) => {
    view.innerHTML = `
      <div class="game-shell race-shell">
        <div class="game-side">
          <div class="live-status" id="rc-status"><div class="ls-text">Łączenie…</div><div class="ls-bar"><i id="rc-bar"></i></div></div>
          <div class="rc-types" id="rc-types" role="tablist">${Object.entries(TYPES).map(([k, t]) => `<button type="button" role="tab" data-t="${k}">${t.label}</button>`).join('')}</div>
          <div class="rc-horses" id="rc-horses"></div>
          <div class="rc-pick" id="rc-pick"></div>
          ${G.betField('rc-bet', 'race')}
          <button class="btn btn-green btn-lg btn-block" id="rc-place">Postaw</button>
          <div class="rc-box"><div class="label rc-boxhead">Moje zakłady<button class="btn btn-sm" id="rc-clear" type="button">Wycofaj</button></div><div id="rc-mine"></div></div>
          <div class="rc-box"><div class="label">Zakłady innych graczy</div><div id="rc-others"></div></div>
          <div class="live-results"><div class="label" id="rc-res-title">Wyniki</div><div id="rc-results"></div></div>
          <p class="dim" style="font-size:13px;margin:0">Wszyscy obstawiają ten sam bieg. Runda trwa 45 s: 20 s na zakłady, potem bramki, bieg i podium.
            Mnożniki zawierają stawkę. Wygrane trafiają na saldo po mecie. <a href="poradniki/piekielny-wyscig.html">Zasady i poradnik</a></p>
        </div>
        <div class="game-stage" id="rc-stage">
          <div class="rc-view" id="rc-view">
            <div class="rc-hud">${L.liveBadge}<span class="rc-phase" id="rc-phase"></span></div>
            <ol class="rc-live hidden" id="rc-live" aria-label="Kolejność na żywo"></ol>
            <div class="rc-banner hidden" id="rc-banner"></div>
          </div>
          <div class="rc-strip">
            <div class="rc-wins"><span class="label">Ostatni zwycięzcy</span><div class="rc-winners" id="rc-winners"><span class="muted">Brak</span></div></div>
            <span class="muted rc-players" id="rc-players"></span>
          </div>
        </div>
      </div>
      ${G.gameFooter('Piekielny Wyścig', 'race', ' (łącznie w biegu)')}`;

    const stage = $('#rc-stage'), viewEl = $('#rc-view');
    let alive = true, scene = null, st = null, setFair = null;
    let type = 'win', pick = [];                     // rodzaj zakładu i wybrane konie (przy kolejności: [1., 2.])
    let heldUser = null;                             // saldo wstrzymane do mety
    let sending = false;
    const done = { gates: null, horn: null, near: null, fin: null, pod: null, pop: null };   // runda, w której zdarzenie już było
    const getBet = G.wireBet(view, 'rc-bet', 'race');
    onLeave(() => { alive = false; scene?.dispose(); scene = null; });

    // ── scena (3D albo 2D) ──
    Race3D.mount(viewEl).then((sc) => {
      if (!alive) { sc.dispose(); return; }
      scene = sc;
      viewEl.classList.add('ready', 'mode-' + sc.mode);
      resize();
      if (st) scene.setRound(roundArgs(st));
    }).catch((e) => { viewEl.insertAdjacentHTML('beforeend', `<div class="rc-fail">Nie udało się wczytać toru: ${esc(e.message)}</div>`); });
    function resize() {
      if (!scene) return;
      const r = viewEl.getBoundingClientRect();
      scene.resize(Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height)));
    }
    const ro = new ResizeObserver(resize);
    ro.observe(viewEl);
    // tor poza ekranem (telefon przewinięty do czatu) – nie rysujemy, oszczędzamy baterię; dźwięki i lista grają dalej
    let onScreen = true;
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((e) => { onScreen = e[0].isIntersecting; }) : null;
    io?.observe(viewEl);
    onLeave(() => { ro.disconnect(); io?.disconnect(); });
    viewEl._rc = { roundMs: () => roundMs(), scene: () => scene, state: () => st };   // do testów (dwie karty, odświeżenie)
    const roundArgs = (s) => ({ roundId: s.roundId, anim: s.anim, order: s.order });

    /** Czas rundy według zegara serwera (ms od początku rundy). */
    // wspólne połączenie gier na żywo (live.js): zegar bazy, odpytywanie, przerwa przy braku sieci
    const link = liveConnection(view, '/live/race', (r) => apply(r), { smooth: true });
    const srvNow = link.now;
    const roundMs = () => (st ? Math.min(T.CYCLE - 1, Math.max(0, srvNow() - st.roundStart)) : 0);
    const bettingLeft = () => (st ? st.roundStart + 19700 - srvNow() : 0);
    const canBet = () => st && st.phase === 'betting' && bettingLeft() > 600;
    const horse = (h) => st?.horses?.find((x) => x.id === h) || { id: h, name: `Koń ${h}`, p: 0, win: 0, place: 0 };
    const w = (h) => Math.round(horse(h).p * 100);
    const multOf = (t, h1, h2) => (t === 'exacta' ? (h2 ? exMult(w(h1), w(h2)) : 0) : horse(h1)[t]);
    const betText = (b) => b.type === 'exacta'
      ? `<b>${b.h1} → ${b.h2}</b> ${esc(horse(b.h1).name)}, ${esc(horse(b.h2).name)}`
      : `<b>${b.h1}.</b> ${esc(horse(b.h1).name)}`;
    const dot = (h) => `<i class="rc-dot" style="--silk:${SILK[h]}">${h}</i>`;

    // ── wybór rodzaju zakładu i koni ──
    function drawTypes() { $$('#rc-types button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === type))); }
    $$('#rc-types button').forEach((b) => (b.onclick = () => { type = b.dataset.t; pick = type === 'exacta' ? pick.slice(0, 2) : pick.slice(0, 1); drawTypes(); drawHorses(); }));
    drawTypes();

    function drawHorses() {
      if (!st) return;
      const mine = new Set((st.bets || []).filter((b) => b.mine).flatMap((b) => [b.h1, b.h2]).filter(Boolean));
      $('#rc-horses').innerHTML = st.horses.map((h) => {
        const k = pick.indexOf(h.id);
        const m = type === 'exacta' ? (pick.length === 1 && pick[0] !== h.id ? exMult(w(pick[0]), w(h.id)) : null) : h[type];
        return `<button type="button" class="rc-horse ${k >= 0 ? 'sel' : ''} ${mine.has(h.id) ? 'mine' : ''}" data-h="${h.id}" style="--silk:${SILK[h.id]}" aria-pressed="${k >= 0}">
          ${dot(h.id)}<span class="rc-hn"><b>${esc(h.name)}</b><small>${TAG[h.id] || ''} · szansa ${Math.round(h.p * 100)}%</small></span>
          <span class="rc-hm">${k >= 0 && type === 'exacta' ? `<em>${k + 1}.</em>` : m ? x2(m) : '<span class="dim">–</span>'}</span></button>`;
      }).join('');
      drawPick();
    }
    $('#rc-horses').addEventListener('click', (e) => {
      const b = e.target.closest('[data-h]');
      if (!b) return;
      const h = +b.dataset.h;
      if (type === 'exacta') {
        const i = pick.indexOf(h);
        if (i >= 0) pick.splice(i, 1);
        else pick = pick.length >= 2 ? [h] : [...pick, h];
      } else pick = pick[0] === h ? [] : [h];
      Sound.play('click');
      drawHorses();
    });

    function drawPick() {
      const el = $('#rc-pick'), btn = $('#rc-place');
      const ready = type === 'exacta' ? pick.length === 2 : pick.length === 1;
      const m = ready ? multOf(type, pick[0], pick[1]) : 0, a = getBet();
      el.innerHTML = ready
        ? `${TYPES[type].label}: ${type === 'exacta' ? `${dot(pick[0])}→${dot(pick[1])}` : dot(pick[0])} · ${x2(m)} · możliwa wypłata <b>${amt(Math.floor(a * m))}</b>`
        : `<span class="dim">${TYPES[type].hint}</span>`;
      const open = canBet();
      btn.disabled = !ready || !open || sending;
      btn.textContent = !open ? (st && st.phase === 'betting' ? 'Zakłady zamknięte' : 'Bieg trwa – zakłady za chwilę') : ready ? `Postaw ${fmt(a)} ŻK` : 'Wybierz konia';
    }
    $('#rc-bet').addEventListener('input', drawPick);
    $$('.ig-btn', view).forEach((b) => b.addEventListener('click', drawPick));

    // ── zakłady ──
    $('#rc-place').onclick = async () => {
      if (!requireLogin() || !st) return;
      if (!canBet()) return toast('Zakłady na ten bieg są już zamknięte – poczekaj na następny', 'err');
      const ready = type === 'exacta' ? pick.length === 2 : pick.length === 1;
      if (!ready) return toast(type === 'exacta' ? 'Wybierz dwa konie: pierwszego i drugiego' : 'Wybierz konia', 'err');
      const a = getBet();
      const { minBet } = G.limitsFor('race');
      const mineSum = (st.bets || []).filter((b) => b.mine).reduce((s, b) => s + b.amount, 0);
      if (a <= 0) return toast('Podaj kwotę zakładu', 'err');
      if (a + mineSum < Math.round(minBet * 100)) return toast(`Minimalna łączna stawka w biegu to ${fmt(minBet * 100)} ŻK`, 'err');
      if (state.user && a > state.user.balance) return toast('Nie masz tyle ŻK na saldzie', 'err');
      sending = true; drawPick();
      try {
        await link.load('/live/race/bet', { bets: [{ type, h1: pick[0], h2: type === 'exacta' ? pick[1] : null, amount: a / 100 }], req: reqId() });
        Sound.play('chip');
        toast(`Postawiono ${fmt(a)} ŻK · ${TYPES[type].label.toLowerCase()}`, 'ok');
      } catch (e) { toast(e.message, 'err'); } finally { sending = false; drawPick(); }
    };
    $('#rc-clear').onclick = async () => {
      if (!requireLogin() || !st) return;
      if (!(st.bets || []).some((b) => b.mine)) return;
      if (!canBet()) return toast('Zakłady są już zamknięte – nie można ich wycofać', 'err');
      try { await link.load('/live/race/clear', {}); toast('Wycofano Twoje zakłady', 'ok'); } catch (e) { toast(e.message, 'err'); }
    };

    // ── listy: moje zakłady, zakłady innych, wyniki, ostatni zwycięzcy ──
    let listKey = '', histKey = '';
    function drawLists() {
      const bets = st.bets || [];
      const key = JSON.stringify([bets, st.phase, st.results?.round, st.lastResults?.round]);
      if (key !== listKey) {
        listKey = key;
        const mine = bets.filter((b) => b.mine), others = bets.filter((b) => !b.mine);
        $('#rc-mine').innerHTML = mine.length ? `<ul class="rc-bets">${mine.map((b) => `<li>${dot(b.h1)}<span>${TYPES[b.type]?.short}: ${betText(b)}</span><span class="num">${fmt(b.amount)} × ${x2(b.mult)}</span></li>`).join('')}</ul>`
          : '<div class="empty rc-empty">Nie masz zakładów w tym biegu.</div>';
        $('#rc-clear').classList.toggle('hidden', !mine.length || st.phase !== 'betting');
        $('#rc-others').innerHTML = others.length ? `<ul class="rc-bets">${others.slice(0, 20).map((b) => `<li>${dot(b.h1)}<span><b>${nk(b.username)}</b> · ${TYPES[b.type]?.short}: ${b.type === 'exacta' ? `${b.h1} → ${b.h2}` : esc(horse(b.h1).name)}</span><span class="num">${fmt(b.amount)}</span></li>`).join('')}</ul>${others.length > 20 ? `<div class="dim rc-more">i jeszcze ${others.length - 20}…</div>` : ''}`
          : '<div class="empty rc-empty">Nikt inny jeszcze nie obstawił.</div>';
        // wyniki bieżącej rundy dopiero na podium (po mecie), wcześniej – poprzedniej
        const res = st.phase === 'podium' && st.results && roundMs() >= PODIUM_START ? st.results : st.lastResults;
        $('#rc-res-title').innerHTML = res ? `${res === st.results ? 'Wyniki biegu' : 'Poprzedni bieg'} · wygrał ${dot(res.order[0])} ${esc(horse(res.order[0]).name)}` : 'Wyniki';
        $('#rc-results').innerHTML = res ? L.resultsList(res.players) : '<div class="empty" style="padding:14px">Wyniki pojawią się po pierwszym biegu.</div>';
        drawHorses();
      }
      // ostatnich 10 zwycięzców (bieżący dochodzi dopiero po mecie – serwer pokazuje go od podium)
      const hist = (st.history || []).filter((h) => !(h.round === st.roundId && roundMs() < PODIUM_START));
      const hk = hist.map((h) => h.round).join(',');
      if (hk !== histKey) {
        histKey = hk;
        $('#rc-winners').innerHTML = hist.length ? hist.slice(0, 10).map((h) => `<span class="rc-win" title="Bieg ${h.round}: ${esc(horse(h.order[0]).name)}, potem ${esc(horse(h.order[1]).name)}" style="--silk:${SILK[h.order[0]]}">${h.order[0]}</span>`).join('') : '<span class="muted">Brak</span>';
      }
      $('#rc-players').textContent = st.players ? `Graczy w biegu: ${st.players}` : 'Nikt jeszcze nie obstawił.';
    }

    // ── status u góry panelu i nad torem ──
    function drawStatus() {
      if (!st) return;
      const t = roundMs(), now = srvNow();
      let text, pct, ph;
      if (t < T.BET) {
        const left = st.roundStart + T.BET - now;
        text = `<b>Obstawiaj!</b> Start za <b>${L.secs(left)} s</b>`;
        pct = (left / T.BET) * 100; ph = `Zakłady · ${L.secs(left)} s`;
      } else if (t < RACE_START) {
        text = '<b>Konie w bramkach…</b> zakłady zamknięte';
        pct = ((RACE_START - t) / T.GATES) * 100; ph = `Start za ${L.secs(RACE_START - t)} s`;
      } else if (t < PODIUM_START) {
        text = '<b>Bieg trwa!</b>';
        pct = ((PODIUM_START - t) / T.RACE) * 100; ph = 'Bieg';
      } else {
        const left = st.roundStart + T.CYCLE - now;
        text = st.order ? `Wygrał <b>${esc(horse(st.order[0]).name)}</b> · nowy bieg za <b>${L.secs(left)} s</b>` : `Nowy bieg za <b>${L.secs(left)} s</b>`;
        pct = (left / (T.CYCLE - PODIUM_START)) * 100; ph = `Nowy bieg za ${L.secs(left)} s`;
      }
      $('#rc-status .ls-text').innerHTML = text;
      $('#rc-bar').style.width = Math.max(0, Math.min(100, pct)) + '%';
      $('#rc-status').className = `live-status ${t < T.BET ? 'betting' : t < PODIUM_START ? 'playing' : 'results'}`;
      $('#rc-phase').textContent = ph;
      drawPick();
    }
    const statusTimer = setInterval(() => { if (st) { drawStatus(); drawLists(); } }, 250);
    onLeave(() => clearInterval(statusTimer));

    // ── kolejność na żywo (koń gracza wyróżniony) ──
    let liveKey = '';
    function drawLive(t) {
      const el = $('#rc-live');
      const inf = scene && t >= RACE_START && t < PODIUM_START ? scene.info(t) : null;
      if (!inf || !inf.ranks) { if (liveKey) { liveKey = ''; el.classList.add('hidden'); } return; }
      const mine = new Set((st.bets || []).filter((b) => b.mine).flatMap((b) => [b.h1, b.h2]).filter(Boolean));
      const key = inf.ranks.join('') + '|' + inf.finished.join('') + '|' + [...mine].join('');
      if (key === liveKey) return;
      liveKey = key;
      el.classList.remove('hidden');
      el.innerHTML = inf.ranks.map((h) => `<li class="${mine.has(h) ? 'me' : ''} ${inf.finished.includes(h) ? 'fin' : ''}">${dot(h)}<span>${esc(horse(h).name)}</span>${mine.has(h) ? '<b class="rc-you">Ty</b>' : ''}</li>`).join('');
    }

    // ── zdarzenia rundy: róg, kopyta, tłum, wynik ──
    let hoofAcc = 0;
    function events(t, dt) {
      const rid = st.roundId, race = scene?.race;
      const banner = $('#rc-banner');
      if (t >= T.BET && t < RACE_START && done.gates !== rid) {
        done.gates = rid;
        if (t < T.BET + 1500) {
          Sound.play('crowd', 2.2, 0.6);
          // telefon: gracz z zakładem przewinął niżej (karty, czat) – na start biegu wracamy do toru
          const r = viewEl.getBoundingClientRect(), typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '');
          if ((st.bets || []).some((b) => b.mine) && !typing && (r.bottom < 60 || r.top > innerHeight - 60)) {
            viewEl.scrollIntoView({ behavior: Race3D.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
          }
        }
      }
      banner.classList.toggle('hidden', !(t >= T.BET && t < RACE_START));
      if (t >= T.BET && t < RACE_START) banner.textContent = `Zakłady zamknięte · start za ${L.secs(RACE_START - t)}`;
      if (t >= RACE_START && done.horn !== rid) {
        done.horn = rid;
        if (t < RACE_START + 1200) Sound.play('horn');
      }
      if (race && t >= RACE_START && t < RACE_START + race.lastFinishMs + 600) {
        // tętent: tempo z prędkości stawki (zwolnione tempo przy mecie – rzadsze uderzenia)
        const inf = scene.info(t);
        hoofAcc += dt;
        const gap = 0.085 / Math.max(0.3, inf.rate || 1);
        if (hoofAcc > gap) { hoofAcc = 0; Sound.play('hoof', 0.6 + Math.random() * 0.5); }
        if (t >= RACE_START + race.finishMs - 2600 && done.near !== rid) { done.near = rid; Sound.play('crowd', 3.2, 1); }
        if (t >= RACE_START + race.finishMs && done.fin !== rid) {
          done.fin = rid;
          if (t < RACE_START + race.finishMs + 800) Sound.play('crowd', 2.6, 1.6);
        }
      }
      if (t >= PODIUM_START && done.pod !== rid) {
        done.pod = rid;
        listKey = '';                                  // wyniki tej rundy i nowy zwycięzca na pasku
        releaseUser();
      }
      if (t >= PODIUM_START + 700 && st.phase === 'podium' && st.results && done.pop !== rid) popResult();
    }

    function popResult() {
      done.pop = st.roundId;
      const me = st.results.players.find((p) => p.mine);
      G.pushRecent(stage, String(st.results.order[0]), !!(me && me.payout > 0), 'rc-rec', false);
      if (!me) return;
      const lines = (st.bets || []).filter((b) => b.mine).slice(0, 4).map((b) => {
        const hit = b.type === 'win' ? st.order[0] === b.h1 : b.type === 'place' ? st.order.slice(0, 2).includes(b.h1) : st.order[0] === b.h1 && st.order[1] === b.h2;
        return `<div class="bd-row ${hit ? 'pos' : ''}">${hit ? '✓' : '✗'} ${TYPES[b.type].short}: ${b.type === 'exacta' ? `${b.h1} → ${b.h2}` : esc(horse(b.h1).name)}: ${fmt(b.amount)}${hit ? ` × ${x2(b.mult)} = <b>${fmt(Math.floor(b.amount * b.mult))}</b>` : ''}</div>`;
      });
      G.resultPop(stage, { mult: me.bet ? me.payout / me.bet : 0, payout: me.payout, bet: me.bet, kind: me.payout > me.bet ? 'win' : me.payout > 0 ? 'push' : 'lose', lines });
    }

    // ── saldo: w czasie bramek i biegu wstrzymane, odświeżone na podium ──
    function holdUser(u) {
      const t = roundMs();
      if (st && t >= T.BET && t < PODIUM_START) { heldUser = u; return; }
      heldUser = null;
      L.syncUser(u);
    }
    function releaseUser() { if (heldUser) { const u = heldUser; heldUser = null; L.syncUser(u); } }

    function apply(r) {
      const prev = st?.roundId;
      st = r;
      (setFair ||= L.liveExtras(view, 'race'))(r.fair);
      if (prev !== undefined && prev !== st.roundId) { pick = type === 'exacta' ? [] : pick; listKey = ''; G.clearPop?.(stage); }
      holdUser(r.user);
      if (scene) scene.setRound(roundArgs(st));
      drawStatus(); drawLists();
    }

    // odpytywanie: co sekundę, a tuż przed zamknięciem zakładów – zaraz po nim (żeby mieć kolejność i ziarno animacji)
    const interval = () => {
      if (!st) return 1000;
      const toGates = st.roundStart + T.BET - srvNow();
      if (st.phase === 'betting' && toGates > 0 && toGates < 1200) return toGates + 60;
      const toPod = st.roundStart + PODIUM_START - srvNow();
      if (st.phase !== 'podium' && toPod > 0 && toPod < 1200) return toPod + 60;
      return 1000;
    };
    link.poll(interval, () => sending);

    // ── pętla klatek ──
    let last = performance.now(), raf = 0;
    function loop(now) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!st || document.hidden) return;
      const t = roundMs();
      if (scene && onScreen) scene.frame(t, dt);
      drawLive(t);
      events(t, dt);
    }
    raf = requestAnimationFrame(loop);
    onLeave(() => cancelAnimationFrame(raf));
  });
})();
