/* Diabełskie Kasyno – Giełda 24/7. */
'use strict';

(() => {
  const { I, api, toast, fmt, esc, nk, $, $$, route, onLeave, requireLogin } = App;
  const G = Games;
  const { syncUser, liveBadge, liveExtras, niceStep, orderCooldown } = window.Live;

  // ═════════════════════════ GIEŁDA 24/7 ═════════════════════════
  // 8 spółek na 4 rynkach, kursy zmieniają się co ~15 s o ułamki procenta. Plotki: najpierw wiadomość bez kierunku, po 20–60 s wynik – skok kursu w górę albo w dół.
  // Portfel wielu spółek, gra na wzrost i na spadek. Przyszłych kursów strona nie zna – baza wysyła notowania tylko do bieżącego ticku.
  const GX_MARKETS = { tech: 'Technologia', energy: 'Energia', finance: 'Finanse', consumer: 'Konsumpcja', idx: 'Indeks' };
  // [plotka, wynik w górę, wynik w dół]; {n} = nazwa spółki
  const GX_NEWS = {
    company: [
      ['Krążą plotki o wielkim kontrakcie spółki {n} z Ministerstwem Mąk Wiecznych.', 'Spółka {n} podpisuje kontrakt stulecia z Ministerstwem Mąk Wiecznych!', 'Kontrakt przepadł – Ministerstwo wybrało konkurencję spółki {n}.'],
      ['Spółka {n} za chwilę publikuje wyniki kwartalne.', 'Wyniki spółki {n} dużo powyżej oczekiwań!', 'Wyniki spółki {n} rozczarowały – strata w kwartale.'],
      ['Urząd Skarbowy Piekła wszedł na kontrolę do spółki {n}.', 'Kontrola w spółce {n} bez zastrzeżeń – urząd zwraca nadpłatę podatku!', 'Kontrola wykryła w księgach spółki {n} dziurę jak Otchłań.'],
      ['Prezes spółki {n} zwołuje nadzwyczajną konferencję prasową.', 'Prezes spółki {n} pokazuje przełomowy produkt!', 'Prezes spółki {n} podaje się do dymisji.'],
      ['Mówi się, że fundusz z Czyśćca chce przejąć spółkę {n}.', 'Fundusz przejmuje spółkę {n} z wysoką premią!', 'Fundusz wycofuje się z przejęcia spółki {n}.'],
      ['W centrali spółki {n} ktoś widział dym. Pożar czy grillowanie?', 'To tylko grill – spółka {n} dostaje nagrodę BHP i nowe zamówienia.', 'Pożar w spółce {n} potwierdzony – produkcja wstrzymana.'],
    ],
    market: {
      tech: [['Sejm Piekła debatuje nad ustawą o sztucznej inteligencji.', 'Ustawa łagodna – spółki technologiczne świętują!', 'Surowe przepisy – technologia pod presją.'],
        ['Plotki o awarii piekielnego internetu.', 'Awaria zażegnana, a popyt na usługi technologiczne rośnie!', 'Internet padł na pół dnia – technologia traci.']],
      energy: [['OPEC Piekła (Organizacja Producentów Ekstra Ciepła) zbiera się na naradę.', 'OPEC tnie wydobycie – energia drożeje!', 'OPEC zalewa rynek siarką – ceny energii spadają.'],
        ['Synoptycy zapowiadają sezon smażenia grzeszników.', 'Rekordowy sezon smażenia – popyt na ogień rośnie!', 'Grzesznicy się poprawiają – popyt na ogień spada.']],
      finance: [['Rada Polityki Piekielnej obraduje w sprawie stóp procentowych.', 'RPP podnosi stopy – banki zarabiają więcej!', 'RPP tnie stopy – marże banków topnieją.'],
        ['Wycieka raport o złych długach w bankach Piekła.', 'Raport okazał się fałszywy – banki odbijają!', 'Raport prawdziwy – banki tracą zaufanie.']],
      consumer: [['Za chwilę dane o sprzedaży detalicznej w Piekle.', 'Sprzedaż rośnie – grzesznicy kupują na potęgę!', 'Sprzedaż spada – grzesznicy zaciskają pasa.'],
        ['Plotki o nowym podatku od smoły i siarki.', 'Podatku nie będzie – ulga dla konsumentów!', 'Podatek od smoły wchodzi w życie.']],
    },
    all: [
      ['Lucyfer za chwilę wygłosi orędzie do narodu.', 'Lucyfer ogłasza program „500 dusz plus” – hossa na całej giełdzie!', 'Lucyfer zapowiada zaciskanie pasa – bessa na całej giełdzie.'],
      ['Napięcie na granicy z Niebem rośnie.', 'Pokój z Niebem podpisany – rynki szaleją z radości!', 'Wojna z Niebem! Panika na całej giełdzie.'],
      ['Agencja ratingowa Smoody’s ocenia wiarygodność Piekła.', 'Rating Piekła podniesiony do AAA!', 'Rating Piekła obniżony do poziomu śmieciowego.'],
    ],
  };
  function gxNewsText(n, names) {
    const t = n.kind === 'company' ? GX_NEWS.company[n.tpl] : n.kind === 'market' ? GX_NEWS.market[n.target]?.[n.tpl] : GX_NEWS.all[n.tpl];
    if (!t) return { rumor: 'Na rynku krąży plotka…', result: '' };
    const f = (s) => s.replaceAll('{n}', names[n.target] || n.target || '');
    return { rumor: f(t[0]), result: n.done ? f(n.up ? t[1] : t[2]) : '' };
  }

  route('stock24', (view) => {
    const S = G.store;
    let vw = String(S.get('stock24.view', 'WIG'));            // wykres: 'WIG' (indeks) albo symbol spółki
    let tsym = String(S.get('stock24.sym', 'DIAB'));           // spółka w panelu zlecenia
    let side = S.get('stock24.side', 'long') === 'short' ? 'short' : 'long';
    let range = Number(S.get('stock24.range2', 300)) || 300;
    let tab = String(S.get('stock24.tab', 'inv'));
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="gx-order">
            <select class="select" id="gx-sym" aria-label="Spółka"></select>
            <div class="seg gx-side" id="gx-side"><button type="button" data-s="long">▲ Na wzrost</button><button type="button" data-s="short">▼ Na spadek</button></div>
          </div>
          <div id="gx-pos-card" class="sx-card" hidden></div>
          ${G.betField('gx-bet', 'stock24')}
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="gx-tp" aria-label="Auto-sprzedaż przy zysku w procentach" type="number" inputmode="decimal" min="1" step="1" placeholder="zysk"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="gx-sl" aria-label="Auto-sprzedaż przy stracie w procentach" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="gx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="gx-btn" disabled>Łączenie…</button>
          <div class="gx-note" id="gx-note" hidden></div>
          <div id="gx-port" class="gx-port" hidden></div>
          <p class="dim" style="font-size:13px;margin:0">Giełda 24/7: 8 spółek z 4 rynków, kursy zmieniają się spokojnie – co ok. 15 s o dziesiąte części procenta; duże skoki przynoszą tylko plotki.
            <b>Na wzrost</b> – kupujesz akcje i zarabiasz, gdy kurs rośnie. <b>Na spadek</b> – zarabiasz, gdy kurs spada; gdy kurs urośnie prawie 2×, pozycja jest likwidowana (tracisz wkład).
            Możesz mieć kilka spółek naraz, dokupować i sprzedawać połowę albo całość. <b>Plotki</b> w wiadomościach zapowiadają ruch kursu – po 20–60 s okazuje się, czy w górę, czy w dół (tak samo prawdopodobne).
            Kupno jest o 0,5% droższe, a sprzedaż o 0,5% tańsza od kursu na wykresie – to jedyna przewaga kasyna.</p>
        </div>
        <div class="game-stage" id="gx-stage">
          <div class="recent-results" id="gx-recent" title="Ostatnie transakcje graczy"></div>
          <div class="crash-stage stock-stage s24-stage">
            <canvas id="gx-canvas"></canvas>
            <div class="st-head">
              <div class="st-ticker"><b id="gx-tk">WIG</b><span id="gx-name">WIG-Piekło</span><span class="st-chg" id="gx-chg"></span></div>
              <div class="cr-mult" id="gx-price">–</div>
              <div class="cr-sub" id="gx-sub">Łączenie…</div>
            </div>
            <div class="sx-range" id="gx-range">${[[60, '1 min'], [300, '5 min'], [900, '15 min'], [3600, '1 h']].map(([s, t]) => `<button type="button" data-s="${s}">${t}</button>`).join('')}</div>
            <div class="cr-live">${liveBadge}</div>
          </div>
          <div class="gx-grid">
            <div class="live-results"><div class="label">Notowania <span class="dim" style="font-weight:600">· kliknij, aby zobaczyć wykres</span></div>
              <table class="tbl live-tbl gx-qt"><thead><tr><th>Spółka</th><th class="num">Kurs</th><th class="num gx-c5">5 min</th><th class="num">1 h</th><th class="gx-sp"></th></tr></thead><tbody id="gx-qbody"></tbody></table></div>
            <div class="live-results"><div class="label">Wiadomości z rynku</div><div id="gx-news" class="gx-news"></div></div>
          </div>
          <div class="live-results">
            <div class="tabs gx-tabs" id="gx-tabs"><button type="button" data-t="inv">Inwestorzy</button><button type="button" data-t="trades">Transakcje</button><button type="button" data-t="rank">Ranking tygodnia</button></div>
            <div id="gx-tab"></div>
          </div>
        </div>
      </div>
      ${G.gameFooter('Giełda 24/7', 'stock24')}`;

    const getBet = G.wireBet(view, 'gx-bet', 'stock24');
    const btn = $('#gx-btn'), priceEl = $('#gx-price'), subEl = $('#gx-sub'), chgEl = $('#gx-chg'), noteEl = $('#gx-note');
    const tpIn = $('#gx-tp'), slIn = $('#gx-sl'), autoSave = $('#gx-auto-save'), posCard = $('#gx-pos-card'), symSel = $('#gx-sym');
    const canvas = $('#gx-canvas'), ctx = canvas.getContext('2d'), stage = $('#gx-stage');
    let st = null, ticks = [], hist = [], split = null, busy = false, raf = 0, shown = 0, built = false;
    let btnKey = '', cardKey = '', tabKey = '', rank = null, rankAt = 0;
    const names = {};
    // oprawa: świecąca linia, byk i diabeł-niedźwiedź (trend 5 min, wyniki plotek), alarm likwidacji, deszcz monet
    let FXS = null, alive = true;
    const gxStage = $('.s24-stage', view);
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('stock').then((m) => { if (m && alive) { FXS = m.createStock({ stage: gxStage, canvas, priceEl }); gxStage.fxStock = FXS; } }).catch(() => {});
    onLeave(() => { alive = false; FXS?.dispose(); FXS = null; });

    const pctVal = (el, max) => {
      const v = parseFloat(String(el.value).replace(',', '.'));
      return v >= 1 ? Math.min(max, Math.round(v * 100) / 100) : null;
    };
    const fmtP = (v) => Number(v).toFixed(2).replace('.', ',');
    const pct = (v, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d).replace('.', ',')}%`;
    const pcls = (v) => (v >= 0 ? 'pos' : 'neg');
    const quote = (s) => st?.quotes.find((x) => x.sym === s);
    const myPos = (s) => st?.positions.find((p) => p.mine && p.sym === s);
    const mineAll = () => (st ? st.positions.filter((p) => p.mine) : []);
    const tpMax = () => (side === 'short' ? 99 : 100000);
    const cur = () => (ticks.length ? ticks[ticks.length - 1][1] : 0);
    const sideTxt = (s) => (s === 'short' ? 'na spadek' : 'na wzrost');
    function secsAgo(t) {
      const s = Math.max(0, Math.round((srvNow() - t) / 1000));
      return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
    }
    /** Przycisk reaguje już przy wciśnięciu – przy sprzedaży liczy się każdy ułamek sekundy. */
    function fastBtn(b, fn) {
      let skip = 0;
      b.addEventListener('pointerdown', (e) => { if (e.button !== 0 || b.disabled) return; e.preventDefault(); skip = Date.now() + 1500; fn(); });
      b.onclick = () => { if (Date.now() < skip) { skip = 0; return; } fn(); };
    }

    // ── wybór wykresu, spółki, kierunku, zakresu ──
    function setView(v) {
      if (v === vw) return;
      vw = v; S.set('stock24.view', v);
      ticks = []; hist = []; split = null; shown = 0;
      $$('#gx-qbody tr').forEach((tr) => tr.classList.toggle('on', tr.dataset.v === vw));
      renderHead();
      renderSide();
      // Trwający odczyt sam zleci pobranie ostatnio wybranego wykresu.
      if (!link.reading) link.schedule(100);
    }
    function selectSym(s) {
      if (!names[s]) return;
      tsym = s; S.set('stock24.sym', s); symSel.value = s;
      const p = myPos(s);
      if (p && p.side !== side) setSide(p.side);
      syncAuto(true); renderSide();
    }
    function setSide(s) {
      side = s; S.set('stock24.side', s);
      $$('#gx-side button').forEach((b) => b.classList.toggle('active', b.dataset.s === s));
      $('#gx-side').dataset.s = s;
      tpIn.max = tpMax();
      renderSide();
    }
    $$('#gx-side button').forEach((b) => { b.onclick = () => setSide(b.dataset.s); });
    const cooldown = orderCooldown(renderSide);
    const link = liveConnection(view, '/live/stock24', apply, {
      recoverAfter: 1400,
      // Przy powrocie A → B → A potrzebna jest pełna historia, nie przyrost A.
      outdated: ({ view, since }) => view !== vw || (!ticks.length && since > 0),
      params: (body) => ({ view: vw, since: ticks.at(-1)?.[0] ?? 0, ...body }),
      lock: renderSide,
    });
    const { now: srvNow, load, refresh } = link;
    setSide(side);
    symSel.onchange = () => { selectSym(symSel.value); setView(symSel.value); };
    $$('#gx-range button').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.s) === range);
      b.onclick = () => { range = Number(b.dataset.s); S.set('stock24.range2', range); $$('#gx-range button').forEach((x) => x.classList.toggle('on', x === b)); };
    });
    $$('#gx-tabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.t === tab);
      b.onclick = () => { tab = b.dataset.t; S.set('stock24.tab', tab); $$('#gx-tabs button').forEach((x) => x.classList.toggle('active', x === b)); tabKey = ''; renderTab(); };
    });
    tpIn.oninput = () => { if (!myPos(tsym)) S.set('stock24.tp', tpIn.value); renderSide(); };
    slIn.oninput = () => { if (!myPos(tsym)) S.set('stock24.sl', slIn.value); renderSide(); };
    /** Pola auto-sprzedaży: przy otwartej pozycji – jej progi, bez pozycji – zapamiętane ustawienie zlecenia. */
    let autoFor = null;
    function syncAuto(force) {
      const p = myPos(tsym), key = p ? `${p.sym}:${p.side}:${p.at}` : `new:${tsym}`;
      if (!force && key === autoFor) return;
      autoFor = key;
      if (p) { tpIn.value = p.tp ?? ''; slIn.value = p.sl ?? ''; } else { tpIn.value = S.get('stock24.tp', ''); slIn.value = S.get('stock24.sl', ''); }
    }

    /** Tabela notowań i lista spółek – budowane raz, potem zmieniamy tylko liczby (kliknięcia nie giną). */
    function build(r) {
      if (built) return;
      built = true;
      for (const q of r.quotes) names[q.sym] = q.name;
      if (!names[tsym]) tsym = 'DIAB';
      if (vw !== 'WIG' && !names[vw]) vw = 'WIG';
      const groups = {};
      for (const q of r.quotes) (groups[q.market] ||= []).push(q);
      symSel.innerHTML = Object.entries(groups).map(([m, qs]) => `<optgroup label="${esc(GX_MARKETS[m] || m)}">${qs.map((q) => `<option value="${q.sym}">${q.sym} – ${esc(q.name)}</option>`).join('')}</optgroup>`).join('');
      symSel.value = tsym;
      const row = (v, nm, mk) => `<tr data-v="${v}" class="${v === vw ? 'on' : ''}"><td><div class="gx-co"><div><b class="gx-tk">${v}</b><i class="gx-own" hidden></i></div><div class="gx-co2"><span class="gx-nm">${esc(nm)}</span>${mk ? `<span class="gx-mk gx-mk-${mk}">${esc(GX_MARKETS[mk] || mk)}</span>` : ''}</div></div></td>
        <td class="num gx-p"></td><td class="num gx-c5"></td><td class="num gx-c60"></td><td class="gx-sp"></td></tr>`;
      $('#gx-qbody').innerHTML = row('WIG', 'WIG-Piekło', 'idx') + r.quotes.map((q) => row(q.sym, q.name, q.market)).join('');
      $('#gx-qbody').addEventListener('pointerdown', (e) => {
        const tr = e.target.closest('tr[data-v]');
        if (!tr) return;
        if (tr.dataset.v !== 'WIG') selectSym(tr.dataset.v);
        setView(tr.dataset.v);
      });
      syncAuto(true);
    }
    function spark(vals, last) {
      const v = (vals || []).concat(last != null ? [last] : []);
      if (v.length < 2) return '';
      let lo = Math.min(...v), hi = Math.max(...v);
      if (hi - lo < hi * 0.002) { hi += hi * 0.001; lo -= hi * 0.001; }
      const pts = v.map((x, i) => `${(i / (v.length - 1) * 78 + 1).toFixed(1)},${(23 - (x - lo) / (hi - lo) * 22).toFixed(1)}`).join(' ');
      return `<svg viewBox="0 0 80 24" width="80" height="24" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${v[v.length - 1] >= v[0] ? '#3ddc84' : '#ff5a78'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    }
    function renderQuotes() {
      const mine = new Map(mineAll().map((p) => [p.sym, p.side]));
      const rows = [['WIG', st.index.value, st.index.ch5, st.index.ch60, st.index.spark]].concat(st.quotes.map((q) => [q.sym, q.price, q.ch5, q.ch60, q.spark]));
      for (const [v, p, c5, c60, sp] of rows) {
        const tr = $(`#gx-qbody tr[data-v="${v}"]`);
        if (!tr) continue;
        const cells = tr.children;
        const prev = Number(tr.dataset.p || 0);
        if (prev && p !== prev) { tr.classList.remove('up', 'down'); void tr.offsetWidth; tr.classList.add(p > prev ? 'up' : 'down'); }
        tr.dataset.p = p;
        cells[1].textContent = fmtP(p);
        cells[2].innerHTML = c5 == null ? '–' : `<span class="${pcls(c5)}">${pct(c5)}</span>`;
        cells[3].innerHTML = c60 == null ? '–' : `<span class="${pcls(c60)}">${pct(c60)}</span>`;
        cells[4].innerHTML = spark(sp, p);
        const own = tr.querySelector('.gx-own');
        if (own) {
          const s = mine.get(v);
          own.hidden = !s;
          own.className = `gx-own ${s === 'short' ? 'short' : 'long'}`;
          own.title = s ? `Masz pozycję ${sideTxt(s)}` : '';
          own.textContent = s === 'short' ? '▼' : '▲';
        }
      }
    }

    let newsKey = '';
    function renderNews() {
      const key = JSON.stringify([st.news.map((n) => [n.id, n.done]), !st.news.length || Date.now() - Math.max(...st.news.map((n) => n.at)) > 5 * 60000]);
      if (key === newsKey) { updateNewsTimes(); return; }
      const fresh = newsKey !== '';
      const old = new Set(newsKey ? JSON.parse(newsKey)[0].map((x) => `${x[0]}:${x[1]}`) : []);
      newsKey = key;
      const quiet = !st.news.length || Date.now() - Math.max(...st.news.map((n) => n.at)) > 5 * 60000;
      $('#gx-news').innerHTML = (quiet && st.news.length ? '<div class="gx-quiet dim">Cisza na rynku – nowa plotka pojawia się średnio co ok. 2 minuty, gdy ktoś jest na giełdzie.</div>' : '') + (st.news.length ? st.news.map((n) => {
        const t = gxNewsText(n, names);
        const who = n.kind === 'company' ? `<b class="gx-tk">${esc(n.target)}</b>` : n.kind === 'market' ? `<span class="gx-mk gx-mk-${esc(n.target)}">${esc(GX_MARKETS[n.target] || n.target)}</span>` : '<span class="gx-mk gx-mk-all">Cała giełda</span>';
        const isNew = fresh && !old.has(`${n.id}:${n.done}`);
        return `<div class="gx-ni ${n.done ? (n.up ? 'up' : 'down') : 'wait'}${isNew ? ' new' : ''}">
          <div class="gx-nh">${who}<span class="dim gx-nt" data-at="${n.at}"></span></div>
          <div class="gx-nr">${n.done ? '' : '<span class="gx-q">PLOTKA</span> '}${esc(t.rumor)}</div>
          ${n.done ? `<div class="gx-nres"><b>${n.up ? '▲' : '▼'} ${n.up ? '+' : '−'}${n.size}%</b> ${esc(t.result)}</div>` : '<div class="gx-nres dim">Czekamy na potwierdzenie… (20–60 s)</div>'}
        </div>`;
      }).join('') : '<div class="empty" style="padding:14px">Na razie cisza na rynku – nowa plotka pojawia się średnio co ok. 2 minuty.</div>');
      updateNewsTimes();
      if (fresh && st.news.some((n) => !old.has(`${n.id}:${n.done}`) && n.done)) Sound.play('chip');
      // wynik plotki dla oglądanego wykresu: byk albo diabeł-niedźwiedź reaguje, iskry przy kursie
      const hit = fresh && st.news.find((n) => n.done && !old.has(`${n.id}:${n.done}`) && (vw === 'WIG' || (n.syms || []).includes(vw)));
      if (hit && FXS) { FXS.react(hit.up ? 1 : -1, { force: true }); FXS.burst(hit.up ? 1 : -1, Math.min(1.6, 0.6 + Number(hit.size || 0) / 4)); }
    }
    function updateNewsTimes() {
      $$('#gx-news .gx-nt').forEach((el) => { el.textContent = `${secsAgo(Number(el.dataset.at))} temu`; });
    }

    function renderHead() {
      const isIdx = vw === 'WIG';
      $('#gx-tk').textContent = vw;
      $('#gx-name').textContent = isIdx ? 'WIG-Piekło – indeks 8 spółek' : `${names[vw] || ''} · ${GX_MARKETS[quote(vw)?.market] || ''}`;
      if (!st) return;
      if (!ticks.length) {
        shown = lastTickT = 0;
        priceEl.textContent = subEl.textContent = '–';
        priceEl.className = 'cr-mult';
        chgEl.textContent = '';
        draw();
        return;
      }
      const q = isIdx ? st.index : quote(vw);
      if (!q) return;
      const p = isIdx ? null : myPos(vw);
      let extra = '';
      if (p) {
        const d = p.value - p.cost;
        extra = ` · Twoja pozycja ${sideTxt(p.side)}: <b class="${pcls(d)}">${pct((p.value / p.cost - 1) * 100)}</b>`;
      } else if (!isIdx) extra = ` · kupno ${fmtP(cur() * 1.005)} · sprzedaż ${fmtP(cur() * 0.995)}`;
      subEl.innerHTML = `5 min: <b class="${pcls(q.ch5 ?? 0)}">${pct(q.ch5 ?? 0)}</b> · 1 h: <b class="${pcls(q.ch60 ?? 0)}">${pct(q.ch60 ?? 0)}</b>${extra}`;
      subEl.className = 'cr-sub';
    }

    /** Dokleja notowania wykresu; po zmianie spółki albo „splicie” wykres jest pobierany od nowa. */
    function merge(r) {
      if (r.view !== vw) return 'skip';
      if (split !== null && r.split !== split) { ticks = []; hist = []; split = null; return 'reset'; }
      split = r.split;
      if (r.hist) hist = r.hist.slice();
      const last = ticks.length ? ticks[ticks.length - 1][0] : 0;
      for (const t of r.ticks) if (t[0] > last) ticks.push(t);
      const from = r.now - 5 * 60000 - 5000;
      let k = 0;
      while (k < ticks.length && ticks[k][0] < from) k++;
      if (k) {
        for (let i = 0; i < k; i++) if (!hist.length || ticks[i][0] >= hist[hist.length - 1][0] + 4000) hist.push(ticks[i]);
        ticks.splice(0, k);
      }
      const h0 = r.now - 3600000 - 10000;
      k = 0;
      while (k < hist.length && hist[k][0] < h0) k++;
      if (k) hist.splice(0, k);
      return 'ok';
    }

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!ticks.length) return;
      const now = srvNow(), t0 = now - range * 1000;
      const src = range > 300 ? hist.concat(ticks) : ticks;
      const vis = [];
      for (let i = 0; i < src.length; i++) if (src[i][0] >= t0 || (i + 1 < src.length && src[i + 1][0] >= t0)) vis.push(src[i]);
      if (!vis.length) return;
      const mine = vw === 'WIG' ? null : myPos(vw);
      let lo = Infinity, hi = -Infinity;
      for (const [, v] of vis) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (mine) { lo = Math.min(lo, mine.entry); hi = Math.max(hi, mine.entry); }
      const span = Math.max(hi * 0.004, hi - lo);
      hi += span * 0.18; lo -= span * 0.12;
      const head = $('.st-head', view);
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4), yTxt = (v) => v.toFixed(ys < 0.1 ? 2 : ys < 1 ? 1 : 0).replace('.', ',');
      // margines z lewej rośnie z długością etykiet („1067,75” przy indeksie WIG nie mieści się w 44 px)
      const padL = Math.max(w < 500 ? 44 : 58, Math.ceil(ctx.measureText(yTxt(hi)).width) + 14), padR = w < 500 ? 66 : 78, padB = 34;
      const padT = Math.min(h * 0.45, Math.max(head ? head.offsetTop + head.offsetHeight + 14 : 140, FXS ? FXS.bottom() + 22 : 0));
      const X = (t) => padL + ((t - t0) / (range * 1000)) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#a08a91'; ctx.fillText(yTxt(v), padL - 8, Y(v));
      }
      // na wąskim ekranie opisy czasu stają się rzadsze, żeby się nie stykały
      const every = { 60: [15, 30], 300: [60, 120], 900: [180, 300], 3600: [600, 1200] }[range] || [60, 120];
      const xs = every.find((s) => (s / range) * (w - padL - padR) >= ctx.measureText('−60 min').width + 14) || every[1];
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let s = 0; s <= range; s += xs) {
        ctx.fillStyle = '#a08a91';
        ctx.fillText(s ? `−${s >= 60 && s % 60 === 0 ? s / 60 + ' min' : s + 's'}` : 'teraz', X(now - s * 1000), h - padB + 10);
      }
      // plotki i ich wyniki na osi czasu (etykiety, które by na siebie nachodziły, pomijamy)
      ctx.save();
      const labels = [];
      const label = (x, txt, col) => { if (!labels.some((l) => Math.abs(l - x) < 30)) { labels.push(x); ctx.fillStyle = col; ctx.fillText(txt, x, padT - 6); } };
      for (const n of st.news) {
        if (vw !== 'WIG' && !n.syms.includes(vw)) continue;
        const at = n.done ? n.doneAt : n.at;
        if (at < t0) continue;
        const x = X(at);
        ctx.setLineDash(n.done ? [] : [3, 4]);
        ctx.strokeStyle = n.done ? (n.up ? 'rgba(61,220,132,.35)' : 'rgba(255,90,120,.35)') : 'rgba(255,213,74,.45)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padT - 6); ctx.lineTo(x, h - padB); ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textBaseline = 'bottom';
        label(x, n.done ? `${n.up ? '▲' : '▼'}${n.size}%` : '?', n.done ? (n.up ? '#3ddc84' : '#ff5a78') : '#ffd54a');
        if (n.done && n.at >= t0) {        // plotka, która zapowiedziała ten ruch
          const xr = X(n.at);
          ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(255,213,74,.3)';
          ctx.beginPath(); ctx.moveTo(xr, padT - 6); ctx.lineTo(xr, h - padB); ctx.stroke(); ctx.setLineDash([]);
          label(xr, '?', 'rgba(255,213,74,.7)');
        }
      }
      ctx.restore();
      const last = vis[vis.length - 1][1];
      const ref = mine ? mine.value >= mine.cost : last >= vis[0][1];
      const col = ref ? '#3ddc84' : '#ff5a78';
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      vis.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(now), Y(last));
      if (FXS) FXS.glowStroke(ctx, col, range > 300 ? 2 : 2.5);
      ctx.strokeStyle = col; ctx.lineWidth = range > 300 ? 2 : 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(now), h - padB); ctx.lineTo(X(vis[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, ref ? 'rgba(61,220,132,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      if (mine) {
        const by = Y(mine.entry);
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,213,74,.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(w - padR, by); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54a'; ctx.font = '700 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${mine.side === 'short' ? 'Twoja gra na spadek od' : 'Twój zakup'} ${fmtP(mine.entry)}`, padL + 6, by - 4);
        if (mine.at >= t0) {
          ctx.beginPath(); ctx.arc(X(mine.at), by, 5.5, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#04140a'; ctx.lineWidth = 2; ctx.stroke();
        }
        if (mine.liq && Y(mine.liq) > padT - 20) {
          const ly = Y(mine.liq);
          ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,90,120,.8)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(padL, ly); ctx.lineTo(w - padR, ly); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = '#ff8aa2'; ctx.fillText(`Likwidacja ${fmtP(mine.liq)}`, padL + 6, ly - 4);
        }
      }
      const hx = X(now), hy = Y(last);
      if (FXS) FXS.headGlow(ctx, hx, hy, col);
      ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillRect(w - padR + 4, hy - 11, padR - 8, 22);
      ctx.fillStyle = '#04140a'; ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fmtP(last), w - padR / 2 + 2, hy + 1);
    }

    let lastTickT = 0;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st || link.paused) return;
      draw();
      if (!ticks.length) return;
      const c = cur();
      shown = shown ? shown + (c - shown) * 0.35 : c;
      if (Math.abs(c - shown) < 0.005) shown = c;
      priceEl.textContent = fmtP(shown);
      const n = ticks.length;
      if (n >= 2 && ticks[n - 1][0] !== lastTickT) {
        lastTickT = ticks[n - 1][0];
        const d = (ticks[n - 1][1] / ticks[n - 2][1] - 1) * 100;
        priceEl.className = `cr-mult ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
      }
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    const betInput = $('#gx-bet');
    function showAmount() {
      const amount = btn.querySelector('.gx-amount');
      if (amount) amount.textContent = getBet() > 0 ? fmt(getBet()) + ' ŻK' : '–';
    }
    betInput.addEventListener('input', renderSide);
    betInput.closest('.input-group').addEventListener('click', renderSide);

    // ── panel zlecenia i pozycji ──
    function renderSide() {
      const q = st && quote(tsym), p = st && myPos(tsym);
      const conflict = p && p.side !== side;
      // przycisk zlecenia
      const key = `${side}:${tsym}:${conflict ? 'conflict' : p ? 'add' : 'new'}`;
      if (key !== btnKey) {
        btnKey = key;
        btn.className = `btn btn-lg btn-block ${side === 'short' ? 'btn-red' : 'btn-green'}`;
        btn.innerHTML = conflict ? `${tsym} · ${sideTxt(p.side)}` : side === 'short'
          ? `▼ ${p ? 'Dołóż' : 'Graj'} na spadek ${tsym} <span class="dock-symbol">za <b class="gx-amount"></b></span><span class="gx-course"> po <b class="cb-p"></b></span>`
          : `${I.chart}${p ? 'Dokup' : 'Kup'} ${tsym} <span class="dock-symbol">za <b class="gx-amount"></b></span><span class="gx-course"> po <b class="cb-p"></b></span>`;
      }
      showAmount();
      const ready = q && (vw !== tsym || ticks.length);
      if (!conflict) btn.querySelector('.cb-p').textContent = ready ? fmtP(q.price * (side === 'short' ? 0.995 : 1.005)) : '–';
      btn.disabled = link.paused || busy || cooldown.active('buy') || !ready || !!conflict || !(getBet() > 0);
      noteEl.hidden = !conflict;
      if (conflict) noteEl.innerHTML = `Masz w ${tsym} grę <b>${sideTxt(p.side)}</b> – żeby grać ${sideTxt(side)}, najpierw ją sprzedaj.`;
      // karta pozycji wybranej spółki
      posCard.hidden = !p;
      if (p) {
        const ck = `${p.sym}:${p.side}`;
        if (ck !== cardKey) {
          cardKey = ck;
          const sh = p.side === 'short';
          posCard.innerHTML = `<div class="sx-card-top"><span class="gx-ph"><b class="gx-tk">${p.sym}</b> ${sh ? '<span class="neg">▼ na spadek</span>' : '<span class="pos">▲ na wzrost</span>'}</span><span class="dim" data-f="age"></span></div>
            <div class="sx-val" data-f="val"></div><div class="sx-pl" data-f="pl"></div>
            <div class="sx-rows"><span>Wkład</span><b data-f="cost"></b><span>${sh ? 'Sprzedane po (śr.)' : 'Kupione po (śr.)'}</span><b data-f="entry"></b>
              <span>${sh ? 'Odkupienie teraz' : 'Sprzedaż teraz'}</span><b data-f="now"></b>${sh ? '<span>Likwidacja przy</span><b class="neg" data-f="liq"></b>' : ''}
              <span data-f="autoL">Auto-sprzedaż</span><b data-f="auto"></b></div>
            <div class="gx-btns"><button class="btn btn-ghost" data-dock-action="sell" data-part="0.5">Sprzedaj połowę</button><button class="btn btn-orange" data-dock-action="sell" data-part="1">Sprzedaj wszystko</button></div>`;
          posCard.querySelectorAll('[data-part]').forEach((b) => {
            const symbol = document.createElement('span');
            symbol.className = 'dock-symbol';
            symbol.textContent = p.sym;
            b.append(symbol);
            fastBtn(b, () => act('close', Number(b.dataset.part)));
          });
        }
        const d = p.value - p.cost, f = (k) => posCard.querySelector(`[data-f="${k}"]`);
        f('age').textContent = `od ${secsAgo(p.at)}`;
        f('val').textContent = `${fmt(p.value)} ŻK`; f('val').className = `sx-val ${pcls(d)}`;
        f('pl').textContent = `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK · ${pct((p.value / p.cost - 1) * 100)}`; f('pl').className = `sx-pl ${pcls(d)}`;
        f('cost').textContent = `${fmt(p.cost)} ŻK${p.buys > 1 ? ` (${p.buys}×)` : ''}`;
        f('entry').textContent = fmtP(p.entry);
        f('now').textContent = ready ? fmtP(q.price * (p.side === 'short' ? 1.005 : 0.995)) : '–';
        if (f('liq')) f('liq').textContent = fmtP(p.liq);
        const n0 = (v) => String(Number(v)).replace('.', ',');
        const auto = [p.tp != null ? `+${n0(p.tp)}%` : '', p.sl != null ? `−${n0(p.sl)}%` : ''].filter(Boolean).join(' / ');
        f('auto').textContent = auto || 'wyłączona';
        posCard.querySelectorAll('[data-part]').forEach((b) => { b.disabled = link.paused || busy || cooldown.active('sell'); });
      } else cardKey = '';
      const changed = p && (pctVal(tpIn, p.side === 'short' ? 99 : 100000) !== (p.tp == null ? null : Number(p.tp)) || pctVal(slIn, 99) !== (p.sl == null ? null : Number(p.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = link.paused || busy;
      renderPort();
    }

    function renderPort() {
      const ps = mineAll(), el = $('#gx-port');
      el.hidden = !ps.length;
      if (!ps.length) {
        if (el.firstChild) el.replaceChildren();
        return;
      }
      const cost = ps.reduce((a, p) => a + p.cost, 0), val = ps.reduce((a, p) => a + p.value, 0), d = val - cost;
      el.innerHTML = `<div class="gx-port-head"><span class="label" style="margin:0">Twój portfel (${ps.length})</span><b class="${pcls(d)}">${fmt(val)} ŻK</b></div>
        <div class="gx-port-sum dim">Wkład ${fmt(cost)} ŻK · wynik <b class="${pcls(d)}">${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK (${pct((val / cost - 1) * 100, 1)})</b></div>
        ${ps.map((p) => `<div class="gx-prow${p.sym === tsym ? ' on' : ''}" data-s="${p.sym}"><b class="gx-tk">${p.sym}</b><span class="${p.side === 'short' ? 'neg' : 'pos'}">${p.side === 'short' ? '▼' : '▲'}</span>
          <span class="gx-pv">${fmt(p.value)} ŻK</span><span class="${pcls(p.value - p.cost)}">${pct((p.value / p.cost - 1) * 100, 1)}</span></div>`).join('')}`;
    }
    $('#gx-port').addEventListener('pointerdown', (e) => {
      const r = e.target.closest('[data-s]');
      if (r) { selectSym(r.dataset.s); setView(r.dataset.s); }
    });

    // ── zakładki: inwestorzy, transakcje, ranking tygodnia ──
    async function loadRank() {
      rankAt = Date.now();
      try { rank = await api('/live/stock24/rank', {}); tabKey = ''; renderTab(); } catch (e) { /* spróbujemy przy następnym odświeżeniu */ }
    }
    function renderTab() {
      if (!st) return;
      if (tab === 'rank' && Date.now() - rankAt > 30000) loadRank();
      const data = tab === 'inv' ? st.positions : tab === 'trades' ? st.trades : rank;
      const key = tab + JSON.stringify(data);
      if (key === tabKey) return;
      tabKey = key;
      const el = $('#gx-tab');
      const sd = (s) => (s === 'short' ? '<span class="neg">▼ spadek</span>' : '<span class="pos">▲ wzrost</span>');
      if (tab === 'inv') {
        const ps = st.positions;
        el.innerHTML = !ps.length ? '<div class="empty" style="padding:14px">Nikt teraz nie ma akcji – zainwestuj jako pierwszy!</div>'
          : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th>Spółka</th><th class="sx-col">Kierunek</th><th class="num">Wkład</th><th class="num">Teraz</th><th class="num">Zysk</th></tr></thead><tbody>
          ${ps.map((p) => `<tr class="${p.mine ? 'me' : ''}"><td><b>${nk(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
            <td><b class="gx-tk">${p.sym}</b></td><td class="sx-col">${sd(p.side)}</td><td class="num">${fmt(p.cost)}</td><td class="num">${fmt(p.value)}</td>
            <td class="num ${pcls(p.value - p.cost)}">${pct((p.value / p.cost - 1) * 100, 1)}</td></tr>`).join('')}</tbody></table>`;
      } else if (tab === 'trades') {
        const ts = st.trades;
        el.innerHTML = !ts.length ? '<div class="empty" style="padding:14px">Jeszcze nikt nic nie sprzedał.</div>'
          : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th>Spółka</th><th class="sx-col">Kierunek</th><th class="num">Wkład</th><th class="num">Wypłata</th><th class="num">Zysk</th></tr></thead><tbody>
          ${ts.map((t) => `<tr class="${t.mine ? 'me' : ''}"><td><b>${nk(t.username)}</b>${t.auto ? ` <span class="dim" style="font-size:12px">${t.auto === 'liq' ? 'likwidacja' : 'auto'}</span>` : ''}<div class="dim" style="font-size:12px">${secsAgo(t.at)} temu</div></td>
            <td><b class="gx-tk">${esc(t.sym || 'DIAB')}</b></td><td class="sx-col">${sd(t.side)}</td><td class="num">${fmt(t.bet)}</td><td class="num">${fmt(t.payout)}</td>
            <td class="num ${pcls(Number(t.pct ?? 0))}">${pct(Number(t.pct ?? 0), 1)}</td></tr>`).join('')}</tbody></table>`;
      } else {
        el.innerHTML = !rank ? '<div class="empty" style="padding:14px">Ładowanie…</div>' : !rank.rows.length ? '<div class="empty" style="padding:14px">W tym tygodniu nikt jeszcze nie zamknął pozycji.</div>'
          : `<div class="dim" style="font-size:12px;padding:0 12px 6px">Zrealizowany zysk ze sprzedanych pozycji od poniedziałku.</div>
          <table class="tbl live-tbl"><thead><tr><th>#</th><th>Inwestor</th><th class="num sx-col">Transakcje</th><th class="num sx-col">Obrót</th><th class="num">Zysk</th></tr></thead><tbody>
          ${rank.rows.map((x, i) => `<tr class="${x.mine ? 'me' : ''}"><td>${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td><td><b>${nk(x.username)}</b>${x.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
            <td class="num sx-col">${x.trades}</td><td class="num sx-col">${fmt(x.volume)}</td><td class="num ${pcls(x.profit)}">${x.profit >= 0 ? '+' : '−'}${fmt(Math.abs(x.profit))}</td></tr>`).join('')}</tbody></table>`;
      }
    }

    let tradesKey = '';
    function renderRecent() {
      const key = JSON.stringify(st.trades.map((x) => x.id));
      if (key === tradesKey) return;
      const animate = tradesKey !== '';
      tradesKey = key;
      const list = st.trades.slice(0, 12).reverse();
      $('#gx-recent').innerHTML = list.map((x, i) => `<span class="${Number(x.pct) >= 0 ? 'w' : 'l'}${animate && i === list.length - 1 ? ' new' : ''}" title="${esc(x.username)}: ${esc(x.sym || '')} ${fmt(x.bet)} → ${fmt(x.payout)} ŻK">${esc(x.sym || '')} ${pct(Number(x.pct), 1)}</span>`).join('')
        || '<span class="dim" style="background:none">Jeszcze nikt nie sprzedał akcji</span>';
    }

    let setFair = null, prevMine = null, justClosed = new Set();
    function apply(r) {
      const m = merge(r);
      st = r;
      build(r);
      (setFair ||= liveExtras(view, 'stock24'))(r.fair);
      syncUser(r.user);
      // auto-sprzedaż albo likwidacja zamknęła moją pozycję
      const now = new Map(mineAll().map((p) => [`${p.sym}:${p.side}`, p]));
      if (prevMine) {
        for (const [k] of prevMine) {
          if (now.has(k) || justClosed.has(k)) continue;
          const [sym] = k.split(':');
          const t = r.trades.find((x) => x.mine && x.sym === sym && x.auto);
          if (t) {
            if (t.auto === 'liq') FXS?.liquidated(); else if (t.payout > t.bet) FXS?.profit(t.payout / t.bet);
            G.resultPop(btn.hasAttribute('data-slot') ? gxStage : stage, { mult: t.payout / t.bet, payout: t.payout, bet: t.bet, kind: t.payout >= t.bet ? 'win' : 'push',
              note: t.auto === 'liq' ? `${sym}: likwidacja` : t.auto === 'tp' ? `${sym}: auto-sprzedaż z zyskiem` : `${sym}: auto-sprzedaż ze stratą` });
          }
        }
      }
      prevMine = now; justClosed.clear();
      syncAuto(false);
      renderQuotes(); renderNews(); renderHead(); renderSide(); renderTab(); renderRecent();
      const vq = vw === 'WIG' ? r.index : quote(vw);
      FXS?.setMood((vq?.ch5 ?? 0) / 1.5);
      if (m === 'reset' || (m === 'skip' && r.view !== vw)) link.schedule(100);
    }

    link.poll(500, () => busy);
    const timer = setInterval(() => { if (st && !link.paused && !busy) { renderSide(); updateNewsTimes(); } }, 1000);
    onLeave(() => clearInterval(timer));

    async function act(a, part) {
      const kind = a === 'auto' ? null : a === 'open' ? 'buy' : 'sell';
      if (link.paused || busy || cooldown.active(kind) || !requireLogin() || !st) return;
      busy = true; renderSide();
      try {
        if (a === 'open') {
          if (!(getBet() > 0)) return;
          const mx = tpMax();
          await load('/live/stock24/open', { sym: tsym, side, amount: getBet() / 100, tp: pctVal(tpIn, mx), sl: pctVal(slIn, 99) });
          cooldown.start(kind);
          Sound.play('chip');
        } else if (a === 'close') {
          const p = myPos(tsym);
          if (!p) return;
          if (part >= 1) justClosed.add(`${p.sym}:${p.side}`);
          const r = await load('/live/stock24/close', { sym: p.sym, side: p.side, part });
          cooldown.start(kind);
          const s = r.sold;
          if (s && s.payout > s.amount) FXS?.profit(s.payout / s.amount);
          if (s) G.resultPop(btn.hasAttribute('data-slot') ? gxStage : stage, { mult: s.payout / s.amount, payout: s.payout, bet: s.amount, kind: s.payout >= s.amount ? 'win' : 'push', note: `${s.sym}: ${s.full ? 'sprzedane' : 'sprzedana połowa'}` });
        } else if (a === 'auto') {
          const p = myPos(tsym);
          if (!p) return;
          await load('/live/stock24/auto', { sym: p.sym, side: p.side, tp: pctVal(tpIn, p.side === 'short' ? 99 : 100000), sl: pctVal(slIn, 99) });
          toast('Auto-sprzedaż zmieniona', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); refresh(); } finally { busy = false; renderSide(); }
    }
    autoSave.onclick = () => act('auto');
    btn.onclick = () => act('open');
    renderHead();
  });
})();
