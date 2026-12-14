/* Diabełskie Kasyno – panel administratora. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, amt, esc, nk, ago, dateTime, $, $$, route, openModal, state, setUser, gameName, TX_TYPES, betDesc, GAMES, ava, ask } = App;

  let tab = 'overview';

  route('admin', (view) => {
    if (!state.user?.isAdmin) {
      view.innerHTML = `<div class="card" style="text-align:center;padding:40px"><h3>Brak dostępu</h3><p class="muted">Ta strona jest dostępna tylko dla administratora.</p></div>`;
      return;
    }
    view.innerHTML = `
      <h1 class="page-title">${I.shield}Panel administratora</h1>
      <div class="tabs" id="ad-tabs" style="margin-bottom:18px;width:max-content;max-width:100%">
        <button data-t="overview">${I.casino}Przegląd</button>
        <button data-t="users">${I.users}Gracze</button>
        <button data-t="history">${I.history}Historia</button>
        <button data-t="tx">${I.list}Transakcje</button>
        <button data-t="codes">${I.gift}Kody</button>
        <button data-t="loans">${I.bank}Kredyty</button>
        <button data-t="settings">${I.cog}Ustawienia</button>
      </div>
      <div id="ad-body"></div>`;
    const show = (t) => {
      tab = t;
      $$('#ad-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.t === t));
      $('#ad-body').innerHTML = '<div class="empty">Ładowanie…</div>';
      // gdy admin zdążył przejść na inną stronę (albo zakładkę), spóźnione wczytanie nie ma gdzie się narysować – bez komunikatu
      ({ overview, users, history, tx: transactions, codes, loans, settings })[t]().catch((e) => { if ($('#ad-body') && tab === t) toast(e.message, 'err'); });
    };
    $$('#ad-tabs button').forEach((b) => (b.onclick = () => show(b.dataset.t)));
    show(tab);
    refreshPendingBadge();
  });

  /** Liczba kont czekających na akceptację – plakietka na zakładce „Gracze”. */
  async function refreshPendingBadge() {
    try {
      const { users: list } = await api('/admin/users');
      const n = list.filter((u) => u.is_approved === false).length;
      const tabBtn = $('#ad-tabs [data-t="users"]');
      if (tabBtn) tabBtn.innerHTML = `${I.users}Gracze${n ? ` <span class="tab-count">${n}</span>` : ''}`;
      const { stats } = await api('/admin/loans');
      const lb = $('#ad-tabs [data-t="loans"]');
      if (lb) lb.innerHTML = `${I.bank}Kredyty${stats.overdue ? ` <span class="tab-count" title="po terminie">${stats.overdue}</span>` : ''}`;
    } catch { /* ignoruj */ }
  }

  async function approveUser(u, approve) {
    if (!approve && !(await ask(`Odrzucić i usunąć konto ${u.username}?`, { title: 'Nowe konto', ok: 'Odrzuć i usuń', danger: true }))) return false;
    try {
      await api(`/admin/users/${u.id}/approve`, { approve });
      toast(approve ? `Zaakceptowano konto ${u.username} – dostało żetony powitalne` : `Usunięto konto ${u.username}`, 'ok');
      return true;
    } catch (e) { toast(e.message, 'err'); return false; }
  }

  async function deleteUser(u) {
    const typed = await ask(`Usunąć NA ZAWSZE konto ${u.username} razem z saldem i historią gier?\nWpisz nazwę konta, aby potwierdzić:`, { title: 'Usuwanie konta', ok: 'Usuń na zawsze', danger: true, input: { placeholder: u.username } });
    if (typed === null) return false;
    if (typed.trim().toLowerCase() !== u.username.toLowerCase()) { toast('Nazwa się nie zgadza – konto nie zostało usunięte', 'err'); return false; }
    try {
      await api(`/admin/users/${u.id}/delete`, {});
      toast(`Usunięto konto ${u.username}`, 'ok');
      return true;
    } catch (e) { toast(e.message, 'err'); return false; }
  }

  // panel mógł już zniknąć (admin przeszedł na inną stronę w trakcie wczytywania) – wtedy rysujemy w nieużywany element
  const body = () => $('#ad-body') || document.createElement('div');
  const signed = (c) => `<span class="${c >= 0 ? 'pos' : 'neg'}">${c >= 0 ? '+' : ''}${fmt(c)}</span>`;

  const statBox = (k, v, sub = '') => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;

  // ───────── historia graczy ─────────
  const MONEY = [['adminIn', 'Dał admin'], ['adminOut', 'Zabrał admin', -1], ['tokens', 'Żetony specjalne od admina'], ['start', 'Żetony powitalne'],
    ['bonus', 'Bonusy (godzinny, dzienny…)'], ['challenge', 'Nagrody za wyzwania'], ['code', 'Kody promocyjne i ukryte kody'],
    ['loan', 'Kredyty wzięte'], ['repay', 'Kredyty spłacone', -1]];
  const gifts = (m) => m.start + m.bonus + m.challenge + m.code;
  const fromAdmin = (m) => m.adminIn - m.adminOut + m.tokens;
  function sumGames(p, game) {
    const o = { rounds: 0, bet: 0, payout: 0 };
    for (const [g, v] of Object.entries(p.games)) if (!game || g === game) { o.rounds += v.rounds; o.bet += v.bet; o.payout += v.payout; }
    return o;
  }
  let ledgerGame = '', ledgerSort = ['result', -1];

  async function history() {
    const { players } = await api('/admin/ledger');
    const cols = [['name', 'Gracz'], ['balance', 'Saldo', 1], ['admin', 'Od admina', 1], ['gifts', 'Bonusy, kody, powitalne', 1],
      ['rounds', 'Rundy', 1], ['bet', 'Postawione', 1], ['payout', 'Wypłacone', 1], ['result', 'Wygrał / przegrał', 1]];
    body().innerHTML = `
      <div class="filters" style="margin-bottom:14px">
        <label class="search">${I.search}<input id="lg-search" placeholder="Szukaj gracza…" autocomplete="off"></label>
        <select class="select" id="lg-game" style="max-width:260px"><option value="">Wszystkie gry</option>${GAMES.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
      </div>
      <div class="stats-grid" id="lg-stats" style="margin-bottom:16px"></div>
      <div class="table-wrap"><table class="tbl lg-tbl"><thead><tr>
        ${cols.map(([k, n, num]) => `<th class="${num ? 'num ' : ''}sortable" data-s="${k}">${n}<i></i></th>`).join('')}<th></th>
      </tr></thead><tbody id="lg-rows"></tbody></table></div>
      <p class="dim" style="font-size:13px;margin-top:10px"><b>Wygrał / przegrał</b> = wypłaty minus stawki (na plusie = gracz wygrał od kasyna). <b>Od admina</b> = żetony dodane minus zabrane ręcznie przez admina, razem z żetonami specjalnymi.
        Wybierz grę, żeby zobaczyć wyniki tylko w niej. Kliknij gracza, żeby zobaczyć całą jego historię.</p>`;
    $('#lg-game').value = ledgerGame;
    const draw = () => {
      const q = $('#lg-search').value.trim().toLowerCase();
      const rows = players.filter((p) => !q || p.username.toLowerCase().includes(q)).map((p) => {
        const g = sumGames(p, ledgerGame);
        return { p, name: p.username.toLowerCase(), balance: p.balance, admin: fromAdmin(p.money), gifts: gifts(p.money), ...g, result: g.payout - g.bet };
      }).filter((r) => !ledgerGame || r.rounds > 0);
      const [k, dir] = ledgerSort;
      rows.sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * dir);
      $$('.lg-tbl th[data-s]').forEach((th) => { th.classList.toggle('on', th.dataset.s === k); th.querySelector('i').textContent = th.dataset.s === k ? (dir < 0 ? ' ▼' : ' ▲') : ''; });
      const all = players.map((p) => p.money);
      const sum = (f) => all.reduce((s, m) => s + f(m), 0);
      const gsum = rows.reduce((s, r) => ({ rounds: s.rounds + r.rounds, bet: s.bet + r.bet, result: s.result + r.result }), { rounds: 0, bet: 0, result: 0 });
      const plus = rows.filter((r) => r.result > 0).length, minus = rows.filter((r) => r.result < 0).length;
      $('#lg-stats').innerHTML = `
        ${statBox('Admin dał graczom', coin() + fmt(sum((m) => m.adminIn)), `zabrał ${fmt(sum((m) => m.adminOut))} ŻK${sum((m) => m.tokens) ? ` · żetony specjalne ${fmt(sum((m) => m.tokens))} ŻK` : ''}`)}
        ${statBox('Bonusy, kody, powitalne', coin() + fmt(sum(gifts)), `w tym wyzwania ${fmt(sum((m) => m.challenge))} ŻK`)}
        ${statBox(`Gracze razem${ledgerGame ? ' · ' + esc(gameName(ledgerGame)) : ''}`, signed(gsum.result), `${gsum.rounds} rund · postawione ${fmt(gsum.bet)} ŻK`)}
        ${statBox('Na plusie / na minusie', `<span class="pos">${plus}</span> / <span class="neg">${minus}</span>`, 'graczy')}`;
      $('#lg-rows').innerHTML = rows.map((r) => `<tr class="lg-row" data-id="${r.p.id}">
          <td><b>${ava(r.p.username, r.p.av, 'ava-xs')} ${nk(r.p.username)}</b>${r.p.admin ? ' <span class="badge admin">admin</span>' : ''}${r.p.blocked ? ' <span class="badge blocked">zablokowany</span>' : ''}</td>
          <td class="num">${amt(r.balance)}</td>
          <td class="num">${r.admin ? signed(r.admin) : '<span class="dim">–</span>'}${r.p.money.adminOut ? `<div class="dim" style="font-size:12px">+${fmt(r.p.money.adminIn)} / −${fmt(r.p.money.adminOut)}</div>` : ''}</td>
          <td class="num">${r.gifts ? fmt(r.gifts) : '<span class="dim">–</span>'}</td>
          <td class="num">${r.rounds}</td><td class="num">${fmt(r.bet)}</td><td class="num">${fmt(r.payout)}</td>
          <td class="num"><b>${signed(r.result)}</b></td>
          <td><button class="btn btn-sm">${I.history}Historia</button></td></tr>`).join('')
        || `<tr><td colspan="9" class="empty">${ledgerGame ? 'Nikt jeszcze nie grał w tę grę.' : 'Brak graczy.'}</td></tr>`;
    };
    draw();
    $('#lg-search').oninput = draw;
    $('#lg-game').onchange = (e) => { ledgerGame = e.target.value; draw(); };
    $$('.lg-tbl th[data-s]').forEach((th) => (th.onclick = () => {
      const k = th.dataset.s;
      ledgerSort = [k, ledgerSort[0] === k ? -ledgerSort[1] : k === 'name' ? 1 : -1];
      draw();
    }));
    $('#lg-rows').onclick = (e) => {
      const tr = e.target.closest('[data-id]');
      if (tr) playerHistory(players.find((p) => p.id === +tr.dataset.id), ledgerGame);
    };
  }

  async function openHistory(id) {
    try {
      const { players } = await api('/admin/ledger');
      const p = players.find((x) => x.id === id);
      if (p) playerHistory(p, '');
    } catch (e) { toast(e.message, 'err'); }
  }

  function playerHistory(p, game0 = '') {
    const m = p.money, tot = sumGames(p, '');
    const games = Object.entries(p.games).map(([g, v]) => ({ g, ...v })).sort((a, b) => b.rounds - a.rounds);
    const money = MONEY.filter(([k]) => m[k]);
    openModal({
      title: `${ava(p.username, p.av, 'ava-sm')} ${esc(p.username)} – pełna historia`, icon: '', wide: 'x',
      body: `
        <div class="stats-grid ph-stats" style="margin-bottom:18px">
          ${statBox('Saldo teraz', coin() + fmt(p.balance), '')}
          ${statBox('Wygrał / przegrał w grach', signed(tot.payout - tot.bet), `${tot.rounds} rund · postawione ${fmt(tot.bet)} ŻK`)}
          ${statBox('Od admina', fromAdmin(m) ? signed(fromAdmin(m)) : '0,00', `dał ${fmt(m.adminIn)} · zabrał ${fmt(m.adminOut)}${m.tokens ? ` · specjalne ${fmt(m.tokens)}` : ''}`)}
          ${statBox('Bonusy, kody, powitalne', coin() + fmt(gifts(m)), m.loan ? `kredyty: wziął ${fmt(m.loan)} · spłacił ${fmt(m.repay)}` : '')}
        </div>
        <div class="label" style="margin-bottom:2px">Wynik w każdej grze</div><div class="dim" style="font-size:12px;margin-bottom:8px">Kliknij grę, żeby zobaczyć tylko jej rundy.</div>
        <div class="table-wrap" style="background:var(--bg);margin-bottom:18px">${games.length ? `<table class="tbl ph-games"><thead><tr>
          <th>Gra</th><th class="num">Rundy</th><th class="num">Postawione</th><th class="num">Wypłacone</th><th class="num">Wygrał / przegrał</th>
          <th class="num">Najw. wygrana</th><th class="num">Najw. strata</th><th class="num">RTP</th><th>Ostatnio</th></tr></thead><tbody>
          ${games.map((g) => `<tr class="lg-row" data-g="${g.g}"><td><b>${esc(gameName(g.g))}</b></td><td class="num">${g.rounds}</td><td class="num">${fmt(g.bet)}</td><td class="num">${fmt(g.payout)}</td>
            <td class="num"><b>${signed(g.payout - g.bet)}</b></td><td class="num">${g.best > 0 ? signed(g.best) : '<span class="dim">–</span>'}</td>
            <td class="num">${g.worst < 0 ? signed(g.worst) : '<span class="dim">–</span>'}</td>
            <td class="num">${g.bet ? ((g.payout / g.bet) * 100).toFixed(1) + '%' : '–'}</td><td class="muted">${ago(g.last)}</td></tr>`).join('')}
          <tr class="ph-total"><td><b>Razem</b></td><td class="num"><b>${tot.rounds}</b></td><td class="num"><b>${fmt(tot.bet)}</b></td><td class="num"><b>${fmt(tot.payout)}</b></td>
            <td class="num"><b>${signed(tot.payout - tot.bet)}</b></td><td></td><td></td><td class="num">${tot.bet ? ((tot.payout / tot.bet) * 100).toFixed(1) + '%' : '–'}</td><td></td></tr>
          </tbody></table>` : '<div class="empty">Ten gracz jeszcze nie grał.</div>'}</div>
        <div class="label" style="margin-bottom:8px">Skąd ma żetony</div>
        <div class="ph-money" style="margin-bottom:18px">${money.length ? money.map(([k, n, sg]) => `<div><span>${n}</span><b class="${sg ? 'neg' : 'pos'}">${sg ? '−' : '+'}${fmt(m[k])} ŻK</b></div>`).join('') : '<div class="dim">Brak wpłat – tylko to, co wygrał.</div>'}</div>
        <div class="ph-head"><div class="label" style="margin:0">Wszystkie rundy</div>
          <select class="select" id="ph-game" style="max-width:240px"><option value="">Wszystkie gry</option>${games.map((g) => `<option value="${g.g}">${esc(gameName(g.g))} (${g.rounds})</option>`).join('')}</select></div>
        <div class="table-wrap" style="background:var(--bg)"><table class="tbl"><thead><tr><th>Kiedy</th><th>Gra</th><th>Wynik</th><th class="num">Stawka</th><th class="num">Wypłata</th><th class="num">Zysk</th></tr></thead>
          <tbody id="ph-bets"><tr><td colspan="6" class="empty">Ładowanie…</td></tr></tbody></table></div>
        <button class="btn btn-sm btn-block hidden" id="ph-more" style="margin-top:8px">Pokaż starsze rundy</button>
        <div class="label" style="margin:18px 0 2px">Wpłaty i korekty salda</div><div class="dim" style="font-size:12px;margin-bottom:8px">Admin, bonusy, kody, kredyty, zwroty.</div>
        <div class="table-wrap" style="background:var(--bg)"><table class="tbl"><thead><tr><th>Kiedy</th><th>Typ</th><th>Notatka</th><th class="num">Kwota</th><th class="num">Saldo po</th><th>Kto</th></tr></thead>
          <tbody id="ph-tx"><tr><td colspan="6" class="empty">Ładowanie…</td></tr></tbody></table></div>
        <button class="btn btn-sm btn-block hidden" id="ph-tx-more" style="margin-top:8px">Pokaż starsze wpisy</button>`,
      onMount(modal) {
        let game = game0 && p.games[game0] ? game0 : '', before = null, txBefore = null, busy = false;
        const sel = $('#ph-game', modal);
        sel.value = game;
        const loadBets = async (reset) => {
          if (busy) return;
          busy = true;
          if (reset) { before = null; $('#ph-bets', modal).innerHTML = '<tr><td colspan="6" class="empty">Ładowanie…</td></tr>'; }
          try {
            const r = await api('/admin/player-bets', { userId: p.id, game, before });
            const html = r.bets.map((b) => `<tr><td class="muted" style="white-space:nowrap">${dateTime(b.created_at)}</td><td>${esc(gameName(b.game))}</td><td class="ph-desc">${betDesc(b)}</td>
              <td class="num">${fmt(b.bet)}</td><td class="num">${fmt(b.payout)}</td><td class="num">${signed(b.payout - b.bet)}</td></tr>`).join('');
            if (reset) $('#ph-bets', modal).innerHTML = html || '<tr><td colspan="6" class="empty">Brak rund.</td></tr>';
            else $('#ph-bets', modal).insertAdjacentHTML('beforeend', html);
            if (r.bets.length) before = r.bets[r.bets.length - 1].id;
            $('#ph-more', modal).classList.toggle('hidden', !r.more);
          } catch (e) { toast(e.message, 'err'); } finally { busy = false; }
        };
        const loadTx = async () => {
          try {
            const r = await api('/admin/player-tx', { userId: p.id, before: txBefore });
            const html = r.transactions.map((t) => `<tr><td class="muted" style="white-space:nowrap">${dateTime(t.created_at)}</td><td><b>${TX_TYPES[t.type] ?? esc(t.type)}</b>${t.game ? ` <span class="dim">· ${esc(gameName(t.game))}</span>` : ''}</td>
              <td class="muted">${esc(t.note ?? '')}</td><td class="num">${signed(t.amount)}</td><td class="num">${t.type === 'tokens' ? '<span class="dim">–</span>' : fmt(t.balance_after)}</td><td>${esc(t.admin_name ?? '–')}</td></tr>`).join('');
            if (txBefore === null) $('#ph-tx', modal).innerHTML = html || '<tr><td colspan="6" class="empty">Brak wpisów.</td></tr>';
            else $('#ph-tx', modal).insertAdjacentHTML('beforeend', html);
            if (r.transactions.length) txBefore = r.transactions[r.transactions.length - 1].id;
            $('#ph-tx-more', modal).classList.toggle('hidden', !r.more);
          } catch (e) { toast(e.message, 'err'); }
        };
        sel.onchange = () => { game = sel.value; loadBets(true); };
        $$('.ph-games [data-g]', modal).forEach((tr) => (tr.onclick = () => {
          game = tr.dataset.g; sel.value = game; loadBets(true);
          sel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }));
        $('#ph-more', modal).onclick = () => loadBets(false);
        $('#ph-tx-more', modal).onclick = loadTx;
        loadBets(true);
        loadTx();
      },
    });
  }

  // ───────── przegląd ─────────
  async function overview() {
    const s = await api('/admin/stats');
    const stat = (k, v, sub = '') => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
    body().innerHTML = `
      <div class="stats-grid">
        ${stat('Gracze', s.users, `${s.online} online teraz`)}
        ${stat('Żetony w obiegu', coin() + fmt(s.totalBalance), '')}
        ${stat('Wydane przez admina / bonusy', coin() + fmt(s.minted), '')}
        ${stat('Łączny obrót', coin() + fmt(s.totalWagered), `${s.rounds} rozegranych rund`)}
        ${stat('Wypłacone wygrane', coin() + fmt(s.totalPaid))}
        ${stat('Wynik kasyna', signed(s.houseProfit), 'obrót minus wypłaty')}
      </div>
      <div class="section"><div class="section-head"><h2>${I.casino}Gry</h2></div>
        <div class="table-wrap">${s.perGame.length ? `<table class="tbl"><thead><tr><th>Gra</th><th class="num">Rundy</th><th class="num">Obrót</th><th class="num">Wypłaty</th><th class="num">Wynik kasyna</th><th class="num">RTP</th></tr></thead><tbody>
          ${s.perGame.map((g) => `<tr><td><b>${esc(gameName(g.game))}</b></td><td class="num">${g.rounds}</td><td class="num">${amt(g.bet)}</td><td class="num">${amt(g.payout)}</td>
            <td class="num">${signed(g.bet - g.payout)}</td><td class="num">${g.bet ? ((g.payout / g.bet) * 100).toFixed(1) + '%' : '–'}</td></tr>`).join('')}
          </tbody></table>` : '<div class="empty">Jeszcze nikt nie grał.</div>'}</div></div>`;
  }

  // ───────── gracze ─────────
  async function users() {
    const { users: list } = await api('/admin/users');
    const pending = list.filter((u) => !u.is_approved);
    const warn = (u) => `${u.same_device.length ? `<div class="warn red">⚠ To samo urządzenie co: <b>${u.same_device.map(esc).join(', ')}</b></div>` : ''}
      ${u.same_ip.length ? `<div class="warn">To samo IP co: ${u.same_ip.map(esc).join(', ')} <span class="dim">(może to być ta sama sieć Wi-Fi)</span></div>` : ''}`;
    body().innerHTML = `
      ${pending.length ? `<div class="card pending-box" style="margin-bottom:16px">
        <h3>${I.users}Nowe konta czekają na akceptację (${pending.length})</h3>
        ${pending.map((u) => `<div class="pending-row">
          <div style="flex:1;min-width:0"><b>${nk(u.username)}</b> <span class="dim">· założone ${ago(u.created_at)}${u.last_ip ? ' · IP ' + esc(u.last_ip) : ''}</span>${warn(u)}</div>
          <div class="row-actions">
            <button class="btn btn-green btn-sm" data-p="1" data-id="${u.id}">Akceptuj</button>
            <button class="btn btn-red btn-sm" data-p="0" data-id="${u.id}">Odrzuć i usuń</button>
          </div></div>`).join('')}
      </div>` : ''}
      <div class="filters" style="margin-bottom:14px">
        <label class="search">${I.search}<input id="u-search" placeholder="Szukaj gracza…" autocomplete="off"></label>
        <button class="btn btn-blue" id="u-add">${I.plus}Dodaj gracza</button>
      </div>
      <div class="table-wrap"><table class="tbl"><thead><tr>
        <th>Gracz</th><th class="num">Saldo</th><th class="num">Obrót</th><th class="num">Bilans gracza</th><th class="num">Rundy</th><th>Ostatnio</th><th>Akcje</th>
      </tr></thead><tbody id="u-rows"></tbody></table></div>`;
    const draw = () => {
      const q = $('#u-search').value.trim().toLowerCase();
      const rows = list.filter((u) => !q || u.username.toLowerCase().includes(q));
      $('#u-rows').innerHTML = rows.map((u) => {
        const online = Date.now() - u.last_seen < 5 * 60_000;
        return `<tr>
          <td><b>${nk(u.username)}</b> ${u.is_admin ? '<span class="badge admin">admin</span>' : ''} ${u.is_blocked ? '<span class="badge blocked">zablokowany</span>' : ''} ${!u.is_approved ? '<span class="badge pending">oczekuje</span>' : ''} ${online ? '<span class="badge online">online</span>' : ''}
            ${u.same_device.length ? `<span class="badge blocked" title="To samo urządzenie co: ${esc(u.same_device.join(', '))}">⚠ multikonto?</span>` : u.same_ip.length ? `<span class="badge pending" title="To samo IP co: ${esc(u.same_ip.join(', '))}">wspólne IP</span>` : ''}</td>
          <td class="num"><b>${amt(u.balance)}</b></td>
          <td class="num">${amt(u.wagered)}</td>
          <td class="num">${signed(u.profit)}</td>
          <td class="num">${u.rounds}</td>
          <td class="muted">${u.last_seen ? ago(u.last_seen) : '–'}</td>
          <td><div class="row-actions">
            ${u.is_approved === false ? `<button class="btn btn-green btn-sm" data-a="approve" data-id="${u.id}">Akceptuj</button>` : ''}
            <button class="btn btn-green btn-sm" data-a="balance" data-id="${u.id}">${I.wallet}Żetony</button>
            <button class="btn btn-sm" data-a="hist" data-id="${u.id}">${I.history}Historia</button>
            <button class="btn btn-sm" data-a="more" data-id="${u.id}">Więcej</button>
          </div></td></tr>`;
      }).join('') || '<tr><td colspan="7" class="empty">Brak graczy.</td></tr>';
    };
    draw();
    $('#u-search').oninput = draw;
    $('#u-add').onclick = addUserModal;
    $$('[data-p]', body()).forEach((b) => (b.onclick = async () => {
      const u = list.find((x) => x.id === +b.dataset.id);
      if (await approveUser(u, b.dataset.p === '1')) { users(); refreshPendingBadge(); }
    }));
    $('#u-rows').onclick = (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const u = list.find((x) => x.id === +b.dataset.id);
      if (b.dataset.a === 'balance') balanceModal(u);
      if (b.dataset.a === 'more') moreModal(u);
      if (b.dataset.a === 'hist') openHistory(u.id);
      if (b.dataset.a === 'approve') approveUser(u, true).then((ok) => { if (ok) { users(); refreshPendingBadge(); } });
    };
  }

  function balanceModal(u) {
    let mode = 'add';
    openModal({
      title: `Żetony: ${esc(u.username)}`, icon: I.wallet,
      body: `
        <div class="stat" style="background:var(--bg);margin-bottom:14px"><div class="k">Obecne saldo</div>
          <div class="v">${coin()}${fmt(u.balance)}</div></div>
        <div class="seg" id="b-mode" style="margin-bottom:14px">
          <button data-m="add" class="active">Dodaj</button><button data-m="sub">Odejmij</button><button data-m="set">Ustaw saldo</button>
        </div>
        <form id="b-form">
          <div class="form-error hidden"></div>
          <div class="field"><label>Kwota (ŻK)</label>
            <div class="input-wrap"><input class="input" id="b-amount" type="number" step="0.5" min="0" required><span class="suffix">${coin()}</span></div></div>
          <div class="chips" style="margin:-4px 0 14px">${[10, 50, 100, 200, 500, 1000].map((v) => `<button type="button" class="btn btn-sm" data-q="${v}">+${v}</button>`).join('')}</div>
          <div class="field"><label>Notatka (opcjonalnie)</label><input class="input" id="b-note" maxlength="200" placeholder="np. nagroda za turniej"></div>
          <div class="stat-pill" style="margin-bottom:14px"><span class="muted">Nowe saldo</span><span id="b-new"></span></div>
          <button class="btn btn-green btn-block btn-lg" type="submit">Zapisz</button>
        </form>`,
      onMount(modal, close) {
        const input = $('#b-amount', modal);
        const calc = () => {
          const c = Math.round((Number(input.value) || 0) * 100);
          const nb = mode === 'set' ? c : mode === 'add' ? u.balance + c : u.balance - c;
          $('#b-new', modal).innerHTML = `${amt(nb, nb < 0 ? 'neg' : '')}`;
          return nb;
        };
        $$('#b-mode button', modal).forEach((b) => (b.onclick = () => {
          mode = b.dataset.m;
          $$('#b-mode button', modal).forEach((x) => x.classList.toggle('active', x === b));
          calc();
        }));
        $$('[data-q]', modal).forEach((b) => (b.onclick = () => { input.value = (Number(input.value) || 0) + +b.dataset.q; calc(); }));
        input.oninput = calc;
        calc();
        $('#b-form', modal).onsubmit = async (e) => {
          e.preventDefault();
          const v = Number(input.value) || 0;
          const err = $('.form-error', modal);
          if (calc() < 0) { err.textContent = 'Saldo nie może być ujemne'; err.classList.remove('hidden'); return; }
          try {
            await api(`/admin/users/${u.id}/balance`, {
              mode: mode === 'set' ? 'set' : 'add',
              amount: mode === 'sub' ? -v : v,
              note: $('#b-note', modal).value,
            });
            toast(`Zaktualizowano saldo gracza ${u.username}`, 'ok');
            close();
            if (u.id === state.user.id) { const { user } = await api('/me'); setUser(user); }
            users();
          } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
        };
      },
    });
  }

  /** Reset statystyk: jednego gracza (u) albo wszystkich (u = null). */
  function resetStatsModal(u) {
    const who = u ? `gracza <b>${esc(u.username)}</b>` : '<b>wszystkich graczy</b>';
    openModal({
      title: u ? `Reset statystyk – ${esc(u.username)}` : 'Reset statystyk wszystkich graczy', icon: I.list,
      body: `<p style="margin-top:0">Statystyki ${who} będą liczone od teraz: liczba gier, wygrane, najlepsze trafienia,
          rekordy w profilu i wpisy w rankingu największych wygranych.</p>
        <p class="muted" style="font-size:14px">Bez zmian zostają: saldo, historia gier, osiągnięcia i prestiż.</p>
        <label class="check" style="margin:10px 0 16px"><input type="checkbox" id="rs-vip"> Zeruj też obrót – poziom VIP wraca do początku</label>
        ${u ? '' : '<div class="field"><label for="rs-confirm"><span>Wpisz <b>RESET</b>, aby potwierdzić</span></label><input class="input" id="rs-confirm" autocomplete="off"></div>'}
        <button class="btn btn-red btn-block" id="rs-go">Resetuj statystyki</button>`,
      onMount(m, close) {
        $('#rs-go', m).onclick = async () => {
          if (!u && $('#rs-confirm', m).value.trim().toUpperCase() !== 'RESET') return toast('Wpisz RESET, aby potwierdzić', 'err');
          try {
            const r = await api('/admin/reset-stats', { userId: u ? u.id : null, all: !u, vip: $('#rs-vip', m).checked });
            toast(u ? `Zresetowano statystyki gracza ${u.username}` : `Zresetowano statystyki ${r.count} graczy`, 'ok');
            close();
            if (!u || u.id === state.user.id) { const { user } = await api('/me'); setUser(user); }
            if (u) users();
          } catch (e) { toast(e.message, 'err'); }
        };
      },
    });
  }

  function moreModal(u) {
    const self = u.id === state.user.id;
    openModal({
      title: `${ava(u.username, u.av, 'ava-sm')} ${esc(u.username)}`, icon: '', wide: true,
      body: `
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px">
          <button class="btn btn-sm" data-a="admin" ${self ? 'disabled' : ''}>${I.shield}${u.is_admin ? 'Odbierz admina' : 'Nadaj admina'}</button>
          <button class="btn btn-sm ${u.is_blocked ? '' : 'btn-red'}" data-a="block" ${self ? 'disabled' : ''}>${u.is_blocked ? 'Odblokuj konto' : 'Zablokuj konto'}</button>
          <button class="btn btn-sm" data-a="hist">${I.history}Pełna historia</button>
          <button class="btn btn-sm" data-a="pass">${I.key}Ustaw nowe hasło</button>
          <button class="btn btn-sm" data-a="stats">${I.list}Resetuj statystyki</button>
          ${u.av ? '<button class="btn btn-sm" data-a="avatar">Usuń avatar</button>' : ''}
          ${u.is_approved === false ? '<button class="btn btn-green btn-sm" data-a="approve">Akceptuj konto</button>' : ''}
          <button class="btn btn-sm btn-ghost" data-a="delete" ${self || u.is_admin ? 'disabled title="Nie można usunąć administratora"' : ''} style="margin-left:auto;color:#ff8aa2">Usuń konto</button>
        </div>
        <form id="m-pass" class="hidden" style="display:flex;gap:8px;margin-bottom:16px">
          <input class="input" name="p" type="text" minlength="6" placeholder="Nowe hasło (min. 6 znaków)" required>
          <button class="btn btn-blue" type="submit">Zapisz</button>
        </form>
        <div class="label" style="margin-bottom:8px">Żetony specjalne <span class="dim" style="text-transform:none;font-weight:600">– działają tylko w wybranej grze, wygrane idą na zwykłe saldo</span></div>
        <div class="card tok-admin" style="background:var(--bg);margin-bottom:16px">
          <div id="m-tok-list"></div>
          <form id="m-tok" class="tok-form">
            <select class="select" id="m-tok-game" required>${GAMES.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
            <div class="input-wrap"><input class="input" id="m-tok-amount" type="number" step="any" required placeholder="Ile ŻK"><span class="suffix">${coin()}</span></div>
            <div class="seg" id="m-tok-mode"><button type="button" data-m="add" class="active">Dodaj</button><button type="button" data-m="set">Ustaw</button></div>
            <input class="input" id="m-tok-note" maxlength="200" placeholder="Notatka (opcjonalnie)">
            <button class="btn btn-green" type="submit">Zapisz</button>
          </form>
          <p class="dim" style="font-size:12px;margin:8px 0 0">„Dodaj” z liczbą ujemną odejmuje. „Ustaw 0” zabiera wszystkie żetony specjalne z tej gry.</p>
        </div>
        <div class="label" style="margin-bottom:8px">Ostatnie gry</div>
        <div class="table-wrap" id="m-bets" style="background:var(--bg)"><div class="empty">Ładowanie…</div></div>
        <div class="label" style="margin:16px 0 8px">Korekty salda</div>
        <div class="table-wrap" id="m-tx" style="background:var(--bg)"><div class="empty">Ładowanie…</div></div>
        <div class="label" style="margin:16px 0 8px">Logowania (IP i urządzenie)</div>
        <div class="table-wrap" id="m-acc" style="background:var(--bg)"><div class="empty">Ładowanie…</div></div>`,
      onMount(modal, close) {
        modal.querySelector('[data-a="admin"]').onclick = async () => {
          try { await api(`/admin/users/${u.id}/flags`, { isAdmin: !u.is_admin }); toast('Zapisano', 'ok'); close(); users(); } catch (e) { toast(e.message, 'err'); }
        };
        modal.querySelector('[data-a="block"]').onclick = async () => {
          if (!u.is_blocked && !(await ask(`Zablokować konto ${u.username}? Gracz zostanie wylogowany.`, { title: 'Blokada konta', ok: 'Zablokuj', danger: true }))) return;
          try { await api(`/admin/users/${u.id}/flags`, { isBlocked: !u.is_blocked }); toast('Zapisano', 'ok'); close(); users(); } catch (e) { toast(e.message, 'err'); }
        };
        modal.querySelector('[data-a="pass"]').onclick = () => $('#m-pass', modal).classList.toggle('hidden');
        modal.querySelector('[data-a="hist"]').onclick = () => { close(); openHistory(u.id); };
        modal.querySelector('[data-a="stats"]').onclick = () => { close(); resetStatsModal(u); };
        const avb = modal.querySelector('[data-a="avatar"]');
        if (avb) avb.onclick = async () => {
          if (!(await ask(`Usunąć avatar gracza ${u.username}? Dostanie o tym powiadomienie.`, { title: 'Avatar gracza', ok: 'Usuń', danger: true }))) return;
          try {
            await api(`/admin/users/${u.id}/avatar`);
            toast('Avatar usunięty', 'ok'); close(); users();
            if (u.id === state.user.id) { const { user } = await api('/me'); setUser(user); }
          } catch (e) { toast(e.message, 'err'); }
        };
        // żetony specjalne
        let tokMode = 'add';
        const drawTok = (t) => {
          const list = Object.entries(t || {}).filter(([, a]) => a > 0);
          $('#m-tok-list', modal).innerHTML = list.length
            ? `<div class="tok-chips">${list.map(([g, a]) => `<button type="button" class="tok-chip" data-g="${g}">${esc(gameName(g))} <b>${fmt(a)} ŻK</b></button>`).join('')}</div>`
            : '<div class="dim" style="margin-bottom:10px">Gracz nie ma żetonów specjalnych.</div>';
          $$('.tok-chip', modal).forEach((c) => (c.onclick = () => { $('#m-tok-game', modal).value = c.dataset.g; }));
        };
        drawTok(u.tokens);
        $$('#m-tok-mode button', modal).forEach((b) => (b.onclick = () => {
          tokMode = b.dataset.m;
          $$('#m-tok-mode button', modal).forEach((x) => x.classList.toggle('active', x === b));
        }));
        $('#m-tok', modal).onsubmit = async (e) => {
          e.preventDefault();
          const game = $('#m-tok-game', modal).value;
          try {
            const r = await api('/admin/tokens', { userId: u.id, game, amount: Number($('#m-tok-amount', modal).value), mode: tokMode, note: $('#m-tok-note', modal).value.trim() || null });
            u.tokens = r.tokens;
            drawTok(r.tokens);
            $('#m-tok-amount', modal).value = ''; $('#m-tok-note', modal).value = '';
            toast(`${u.username}: ${fmt(r.amount)} ŻK żetonów specjalnych w grze ${gameName(game)}`, 'ok');
            if (u.id === state.user.id) { const { user } = await api('/me'); setUser(user); }
          } catch (ex) { toast(ex.message, 'err'); }
        };
        const ap = modal.querySelector('[data-a="approve"]');
        if (ap) ap.onclick = async () => { if (await approveUser(u, true)) { close(); users(); refreshPendingBadge(); } };
        modal.querySelector('[data-a="delete"]').onclick = async () => { if (await deleteUser(u)) { close(); users(); refreshPendingBadge(); } };
        $('#m-pass', modal).onsubmit = async (e) => {
          e.preventDefault();
          try { await api(`/admin/users/${u.id}/password`, { password: e.target.p.value }); toast('Hasło zmienione', 'ok'); e.target.classList.add('hidden'); } catch (ex) { toast(ex.message, 'err'); }
        };
        api(`/admin/bets?user=${u.id}`).then(({ bets }) => {
          $('#m-bets', modal).innerHTML = bets.length ? `<table class="tbl"><thead><tr><th>Gra</th><th>Wynik</th><th class="num">Stawka</th><th class="num">Zysk</th><th>Kiedy</th></tr></thead><tbody>
            ${bets.slice(0, 30).map((b) => `<tr><td>${esc(gameName(b.game))}</td><td>${betDesc(b)}</td><td class="num">${fmt(b.bet)}</td><td class="num">${signed(b.payout - b.bet)}</td><td class="muted">${dateTime(b.created_at)}</td></tr>`).join('')}
            </tbody></table>` : '<div class="empty">Brak gier.</div>';
        });
        api(`/admin/users/${u.id}/access`).then(({ access }) => {
          $('#m-acc', modal).innerHTML = access.length ? `<table class="tbl"><thead><tr><th>Kiedy</th><th>Co</th><th>IP</th><th>Urządzenie</th><th>Inne konta z tym IP/urządzeniem</th></tr></thead><tbody>
            ${access.map((a) => `<tr><td class="muted">${dateTime(a.created_at)}</td><td>${a.kind === 'register' ? 'Rejestracja' : 'Logowanie'}</td>
              <td>${esc(a.ip ?? '–')}</td><td class="muted" title="${esc(a.device ?? '')}">${esc((a.device ?? '–').slice(0, 8))}</td>
              <td>${a.others.length ? `<span class="neg">${a.others.map(esc).join(', ')}</span>` : '<span class="dim">–</span>'}</td></tr>`).join('')}
            </tbody></table>` : '<div class="empty">Brak zapisanych logowań.</div>';
        }).catch(() => {});
        api(`/admin/transactions?user=${u.id}`).then(({ transactions: txs }) => {
          const list = txs.filter((t) => t.type !== 'bet' && t.type !== 'win');
          $('#m-tx', modal).innerHTML = list.length ? `<table class="tbl"><thead><tr><th>Typ</th><th>Notatka</th><th class="num">Kwota</th><th>Kto</th><th>Kiedy</th></tr></thead><tbody>
            ${list.map((t) => `<tr><td>${TX_TYPES[t.type] ?? esc(t.type)}</td><td class="muted">${esc(t.note ?? '')}</td><td class="num">${signed(t.amount)}</td><td>${esc(t.admin_name ?? '–')}</td><td class="muted">${dateTime(t.created_at)}</td></tr>`).join('')}
            </tbody></table>` : '<div class="empty">Brak wpisów.</div>';
        });
      },
    });
  }

  function addUserModal() {
    openModal({
      title: 'Dodaj gracza', icon: I.plus,
      body: `<form id="nu"><div class="form-error hidden"></div>
        <div class="field"><label>Nazwa użytkownika</label><input class="input" name="u" required minlength="3" maxlength="20"></div>
        <div class="field"><label>Hasło <span class="dim">min. 6 znaków</span></label><input class="input" name="p" type="text" required minlength="6"></div>
        <label class="check" style="margin-bottom:14px"><input type="checkbox" name="a"> Administrator</label>
        <button class="btn btn-blue btn-block" type="submit">Utwórz konto</button></form>`,
      onMount(modal, close) {
        $('#nu', modal).onsubmit = async (e) => {
          e.preventDefault();
          const f = e.target;
          try {
            await api('/admin/users', { username: f.u.value, password: f.p.value, isAdmin: f.a.checked });
            toast('Konto utworzone', 'ok'); close(); users();
          } catch (ex) { const el = $('.form-error', modal); el.textContent = ex.message; el.classList.remove('hidden'); }
        };
      },
    });
  }

  // ───────── transakcje ─────────
  async function transactions() {
    const { transactions: all } = await api('/admin/transactions');
    body().innerHTML = `
      <label class="check" style="margin-bottom:14px"><input type="checkbox" id="tx-bets"> Pokaż też zakłady i wygrane</label>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Kiedy</th><th>Gracz</th><th>Typ</th><th>Gra / notatka</th><th class="num">Kwota</th><th class="num">Saldo po</th><th>Admin</th></tr></thead>
      <tbody id="tx-rows"></tbody></table></div>`;
    const draw = () => {
      const withBets = $('#tx-bets').checked;
      const rows = all.filter((t) => withBets || (t.type !== 'bet' && t.type !== 'win'));
      $('#tx-rows').innerHTML = rows.map((t) => `<tr><td class="muted">${dateTime(t.created_at)}</td><td><b>${nk(t.username)}</b></td>
        <td>${TX_TYPES[t.type] ?? esc(t.type)}</td><td class="muted">${esc(t.game ? gameName(t.game) : t.note ?? '')}</td>
        <td class="num">${signed(t.amount)}</td><td class="num">${fmt(t.balance_after)}</td><td>${esc(t.admin_name ?? '')}</td></tr>`).join('')
        || '<tr><td colspan="7" class="empty">Brak transakcji.</td></tr>';
    };
    $('#tx-bets').onchange = draw;
    draw();
  }

  // ───────── kody promocyjne ─────────
  async function codes() {
    const { codes: list } = await api('/admin/codes');
    const randomCode = () => 'DK-' + Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
    const status = (c) => {
      if (!c.active) return '<span class="badge blocked">wyłączony</span>';
      if (c.expires_at && c.expires_at < Date.now()) return '<span class="badge blocked">wygasł</span>';
      if (c.max_uses && c.uses >= c.max_uses) return '<span class="badge pending">wykorzystany</span>';
      return '<span class="badge online">aktywny</span>';
    };
    body().innerHTML = `
      <form class="card code-admin" id="c-form">
        <h3>${I.plus}Nowy kod / edycja</h3>
        <div class="code-grid">
          <div class="field"><label for="c-code">Kod <span class="dim">litery, cyfry, - _</span></label>
            <div class="code-row"><input class="input" id="c-code" maxlength="32" required placeholder="np. DIABEL666" style="text-transform:uppercase">
            <button type="button" class="btn btn-sm" id="c-rand" title="Losowy kod">${I.shuffle}</button></div></div>
          <div class="field"><label for="c-amount">Ile daje <span class="dim">ŻK</span></label>
            <input class="input" id="c-amount" type="number" min="0.01" step="any" required placeholder="np. 50"></div>
          <div class="field"><label for="c-max">Ile razy można użyć <span class="dim">puste = bez limitu</span></label>
            <input class="input" id="c-max" type="number" min="1" step="1" placeholder="bez limitu"></div>
          <div class="field"><label for="c-exp">Ważny do <span class="dim">puste = bezterminowo</span></label>
            <input class="input" id="c-exp" type="datetime-local"></div>
          <div class="field" style="grid-column:1/-1"><label for="c-note">Notatka <span class="dim">widoczna tylko dla admina</span></label>
            <input class="input" id="c-note" maxlength="200" placeholder="np. kod na urodziny Bartka"></div>
          <div class="field" style="grid-column:1/-1"><label for="c-spot">Ukryj na stronie <span class="dim">w tym miejscu pojawi się ledwo widoczny kluczyk – kto go kliknie, dostaje żetony</span></label>
            <select class="input" id="c-spot"><option value="">Nie – zwykły kod do wpisania</option><option value="random">🎲 Losowe miejsce</option>
              ${Object.entries(Hidden.SPOTS).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></div>
        </div>
        <label class="check" style="margin:0 0 14px"><input type="checkbox" id="c-active" checked> Kod aktywny</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-green" type="submit">Zapisz kod</button>
          <button class="btn btn-ghost" type="reset">Wyczyść</button></div>
        <p class="muted" style="font-size:13px;margin:12px 0 0">Każdy gracz może użyć danego kodu tylko raz. Zapisanie istniejącego kodu zmienia jego ustawienia. Gracze wpisują kody w Portfelu albo w Promocjach. Ukryty kod najlepiej ustawić z limitem użyć – np. 1 = wygrywa najszybszy.</p>
      </form>
      <div class="section"><div class="table-wrap"><table class="tbl"><thead><tr>
        <th>Kod</th><th class="num">Daje</th><th class="num">Użycia</th><th>Ważny do</th><th>Status</th><th>Notatka</th><th>Akcje</th></tr></thead><tbody>
        ${list.map((c) => `<tr>
          <td><b class="code-txt">${esc(c.code)}</b>${c.hidden_spot != null ? `<div class="dim" style="font-size:12px;margin-top:2px">🔑 ukryty: ${esc(Hidden.SPOTS[c.hidden_spot] || c.hidden_spot)}</div>` : ''}</td>
          <td class="num">${amt(c.amount)}</td>
          <td class="num" title="${esc(c.used_by.map((x) => x.username).join(', '))}">${c.uses} / ${c.max_uses ?? '∞'}</td>
          <td class="muted">${c.expires_at ? dateTime(c.expires_at) : 'bezterminowo'}</td>
          <td>${status(c)}</td>
          <td class="muted">${esc(c.note ?? '')}</td>
          <td><div class="row-actions">
            <button class="btn btn-sm" data-c="edit" data-code="${esc(c.code)}">Edytuj</button>
            <button class="btn btn-sm" data-c="toggle" data-code="${esc(c.code)}">${c.active ? 'Wyłącz' : 'Włącz'}</button>
            <button class="btn btn-sm" data-c="who" data-code="${esc(c.code)}">Kto użył</button>
            <button class="btn btn-sm btn-ghost" data-c="del" data-code="${esc(c.code)}" style="color:#ff8aa2">Usuń</button>
          </div></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Nie ma jeszcze żadnych kodów.</td></tr>'}
      </tbody></table></div></div>`;

    const f = $('#c-form');
    $('#c-rand').onclick = () => { $('#c-code').value = randomCode(); };
    const toLocal = (ms) => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    const save = async (c) => {
      try { await api('/admin/codes', c); toast(`Zapisano kod ${c.code.toUpperCase()}`, 'ok'); codes(); } catch (e) { toast(e.message, 'err'); }
    };
    const spotValue = () => {
      const v = $('#c-spot').value;
      if (v !== 'random') return v || null;
      const keys = Object.keys(Hidden.SPOTS);
      return keys[Math.floor(Math.random() * keys.length)];
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      const exp = $('#c-exp').value;
      save({
        code: $('#c-code').value.trim(), amount: Number($('#c-amount').value),
        maxUses: $('#c-max').value ? Number($('#c-max').value) : null,
        expiresAt: exp ? new Date(exp).toISOString() : null,
        active: $('#c-active').checked, note: $('#c-note').value.trim() || null, hiddenSpot: spotValue(),
      });
    };
    $$('[data-c]', body()).forEach((b) => (b.onclick = async () => {
      const c = list.find((x) => x.code === b.dataset.code);
      const act = b.dataset.c;
      if (act === 'edit') {
        $('#c-code').value = c.code; $('#c-amount').value = c.amount / 100; $('#c-max').value = c.max_uses ?? '';
        $('#c-exp').value = c.expires_at ? toLocal(c.expires_at) : ''; $('#c-note').value = c.note ?? ''; $('#c-active').checked = c.active; $('#c-spot').value = c.hidden_spot ?? '';
        f.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (act === 'toggle') {
        save({ code: c.code, amount: c.amount / 100, maxUses: c.max_uses, expiresAt: c.expires_at ? new Date(c.expires_at).toISOString() : null, active: !c.active, note: c.note, hiddenSpot: c.hidden_spot });
      } else if (act === 'who') {
        openModal({ title: `Kod ${esc(c.code)} – kto użył`, icon: I.users,
          body: c.used_by.length ? `<div class="table-wrap" style="background:var(--bg)"><table class="tbl"><tbody>${c.used_by.map((u) => `<tr><td><b>${esc(u.username)}</b></td><td class="muted">${dateTime(u.at)}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty">Nikt jeszcze nie użył tego kodu.</div>' });
      } else if (act === 'del') {
        if (!(await ask(`Usunąć kod ${c.code}? Historia jego użyć też zniknie (żetony graczy zostają).`, { title: 'Usuwanie kodu', ok: 'Usuń', danger: true }))) return;
        try { await api('/admin/codes/delete', { code: c.code }); toast(`Usunięto kod ${c.code}`, 'ok'); codes(); } catch (e) { toast(e.message, 'err'); }
      }
    }));
  }

  // ───────── kredyty ─────────
  async function loans() {
    const [d, { users: ulist }] = await Promise.all([api('/admin/loans'), api('/admin/users')]);
    const { STATUS, statusBadge, pct, left } = Credit;
    const st = d.stats;
    const stat = (k, v, sub = '') => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
    const by = (s) => d.loans.filter((l) => l.status === s);
    const offered = by('offered'), active = by('active');
    const closed = d.loans.filter((l) => !['pending', 'offered', 'active'].includes(l.status));
    const who = (l) => `<div><b>${esc(l.username)}</b><div class="dim" style="font-size:12px;text-align:left">${esc(l.credit.level.name)} · ${l.credit.score} pkt · saldo ${fmt(l.balance)}</div></div>`;
    const busyIds = new Set(d.loans.filter((l) => ['pending', 'offered', 'active'].includes(l.status)).map((l) => l.userId));
    const terms = (l) => `${amt(l.amount)} · ${pct(l.rate)} · ${l.days} ${l.days === 1 ? 'dzień' : 'dni'}`;

    body().innerHTML = `
      <div class="stats-grid">
        ${stat('Aktywne kredyty', st.active, st.overdue ? `<span class="neg">${st.overdue} po terminie</span>` : 'wszystkie w terminie')}
        ${stat('Do oddania przez graczy', coin() + fmt(st.outstanding), '')}
        ${stat('Pożyczone łącznie', coin() + fmt(st.lent))}
        ${stat('Zarobione na odsetkach', coin() + fmt(st.interest))}
      </div>

      <div class="section"><div class="section-head"><h2>${I.bank}Aktywne kredyty (${active.length})</h2></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Gracz</th><th>Warunki</th><th class="num">Spłacono</th><th class="num">Zostało</th><th>Termin</th><th>Akcje</th></tr></thead><tbody>
        ${active.map((l) => `<tr><td>${who(l)}</td><td class="muted">${terms(l)}</td><td class="num">${amt(l.repaid)}</td><td class="num"><b>${amt(l.remaining)}</b></td>
          <td>${l.overdue ? `<span class="badge blocked">po terminie</span><div class="dim" style="font-size:12px">${dateTime(l.dueAt)}</div>` : `${dateTime(l.dueAt)}<div class="dim" style="font-size:12px">za ${left(l.dueAt - Date.now())}</div>`}</td>
          <td><div class="row-actions">
            <button class="btn btn-sm" data-l="extend" data-id="${l.id}">Przedłuż</button>
            <button class="btn btn-sm" data-l="collect" data-id="${l.id}" title="Zabiera z salda gracza tyle, ile się da">Ściągnij z salda</button>
            <button class="btn btn-sm btn-ghost" data-l="forgive" data-id="${l.id}" style="color:#ff8aa2">Umorz</button></div></td></tr>`).join('')
          || '<tr><td colspan="6" class="empty">Nikt nie ma teraz kredytu.</td></tr>'}
        </tbody></table></div></div>

      <div class="section"><div class="section-head"><h2>${I.gift}Oferty czekające na gracza (${offered.length})</h2></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Gracz</th><th>Warunki</th><th class="num">Do spłaty</th><th>Wysłana</th><th></th></tr></thead><tbody>
        ${offered.map((l) => `<tr><td>${who(l)}</td><td class="muted">${terms(l)}</td><td class="num">${amt(l.totalDue)}</td><td class="muted">${dateTime(l.createdAt)}</td>
          <td><button class="btn btn-sm btn-ghost" data-l="cancel" data-id="${l.id}">Wycofaj ofertę</button></td></tr>`).join('')
          || '<tr><td colspan="5" class="empty">Brak ofert czekających na przyjęcie.</td></tr>'}
        </tbody></table></div></div>

      <form class="card section" id="lo-form" style="max-width:760px">
        <h3>${I.plus}Zaproponuj kredyt graczowi</h3>
        <div class="lr-grid">
          <div class="field"><label for="lo-user">Gracz</label><select class="select" id="lo-user" required>
            <option value="">— wybierz —</option>
            ${ulist.filter((u) => u.is_approved).map((u) => `<option value="${u.id}" ${busyIds.has(u.id) ? 'disabled' : ''}>${esc(u.username)}${busyIds.has(u.id) ? ' (ma otwarty kredyt)' : ''}</option>`).join('')}</select></div>
          <div class="field"><label for="lo-amount">Kwota (ŻK)</label><input class="input" id="lo-amount" type="number" min="1" step="any" required placeholder="np. 200"></div>
          <div class="field"><label for="lo-rate">Oprocentowanie (%)</label><input class="input" id="lo-rate" type="number" min="0" max="200" step="any" required value="10"></div>
          <div class="field"><label for="lo-days">Okres (dni)</label><input class="input" id="lo-days" type="number" min="1" max="90" step="1" required value="7"></div>
          <div class="field" style="grid-column:1/-1"><label for="lo-note">Wiadomość dla gracza <span class="dim">opcjonalnie</span></label><input class="input" id="lo-note" maxlength="200"></div>
        </div>
        <button class="btn btn-green" type="submit">Wyślij ofertę</button>
        <p class="muted" style="font-size:13px;margin:12px 0 0">Gracz zobaczy ofertę w zakładce Kredyt i musi ją sam przyjąć – dopiero wtedy dostaje żetony. Kara za spóźnienie: ${pct(d.lateFeePct)} kwoty (zmienisz ją w Ustawieniach).</p>
      </form>

      <div class="section"><div class="section-head"><h2>${I.list}Historia kredytów</h2></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Gracz</th><th>Warunki</th><th class="num">Spłacono</th><th>Status</th><th class="num">Punkty</th><th>Zakończony</th></tr></thead><tbody>
        ${closed.map((l) => `<tr><td><b>${esc(l.username)}</b></td><td class="muted">${terms(l)}</td><td class="num">${l.repaid ? amt(l.repaid) : '–'}</td>
          <td>${statusBadge(l.status)}${l.late ? ' <span class="badge blocked">po terminie</span>' : ''}</td>
          <td class="num">${l.points ? `<span class="${l.points > 0 ? 'pos' : 'neg'}">${l.points > 0 ? '+' : ''}${l.points}</span>` : '–'}</td><td class="muted">${dateTime(l.closedAt)}</td></tr>`).join('')
          || '<tr><td colspan="6" class="empty">Brak zakończonych kredytów.</td></tr>'}
        </tbody></table></div></div>`;

    const run = async (body, msg) => {
      try { await api('/admin/loans/decide', body); toast(msg, 'ok'); loans(); refreshPendingBadge(); } catch (e) { toast(e.message, 'err'); }
    };
    $$('[data-l]', body()).forEach((b) => (b.onclick = async () => {
      const l = d.loans.find((x) => x.id === +b.dataset.id);
      const a = b.dataset.l;
      if (a === 'cancel') {
        if (await ask(`Wycofać ofertę dla ${l.username}?`, { title: 'Oferta kredytu', ok: 'Wycofaj', danger: true })) run({ id: l.id, action: 'cancel' }, 'Oferta wycofana');
      } else if (a === 'extend') {
        const days = await ask(`O ile dni przedłużyć termin spłaty dla ${l.username}?`, { title: 'Przedłużenie terminu', ok: 'Przedłuż', input: { value: '3', type: 'number' } });
        if (days === null) return;
        run({ id: l.id, action: 'extend', days: Math.round(Number(days)) }, 'Termin przedłużony');
      } else if (a === 'collect') {
        if (await ask(`Zabrać z salda gracza ${l.username} do ${fmt(l.remaining)} ŻK (tyle, ile ma)? Gracz nie dostanie za to punktów zdolności.`, { title: 'Ściąganie długu', ok: 'Zabierz', danger: true })) run({ id: l.id, action: 'collect' }, 'Ściągnięto z salda');
      } else if (a === 'forgive') {
        const note = await ask(`Umorzyć kredyt gracza ${l.username}? Pozostałe ${fmt(l.remaining)} ŻK przepadnie. Notatka (opcjonalnie):`, { title: 'Umorzenie kredytu', ok: 'Umórz', danger: true, input: { placeholder: 'Notatka' } });
        if (note === null) return;
        run({ id: l.id, action: 'forgive', note: note.trim() || null }, 'Kredyt umorzony');
      }
    }));
    $('#lo-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/admin/loans/offer', { userId: Number($('#lo-user').value), amount: Number($('#lo-amount').value), rate: Number($('#lo-rate').value), days: Number($('#lo-days').value), note: $('#lo-note').value.trim() || null });
        toast('Oferta wysłana – gracz musi ją przyjąć w zakładce Kredyt', 'ok');
        loans();
      } catch (ex) { toast(ex.message, 'err'); }
    };
  }

  // ───────── ustawienia ─────────
  async function settings() {
    const { settings: s } = await api('/admin/settings');
    const num = (k, label, hint, step = 'any') => `<div class="field"><label>${label}<span class="dim">${hint}</span></label>
      <input class="input" type="number" name="${k}" step="${step}" min="0" value="${s[k]}"></div>`;
    const offList = () => state.config?.disabledGames || [];
    body().innerHTML = `
      <div class="card" style="max-width:560px;margin-bottom:16px">
        <h3 style="margin-top:0">Reset statystyk</h3>
        <p class="muted" style="font-size:14px;margin:0 0 12px">Nowy sezon: statystyki i rekordy wszystkich graczy liczą się od nowa (saldo, historia i osiągnięcia zostają).
          Pojedynczego gracza zresetujesz w zakładce Gracze → „Więcej”.</p>
        <button class="btn btn-red" id="s-reset-all">${I.list}Resetuj statystyki wszystkich</button>
      </div>
      <div class="card games-onoff" style="max-width:560px;margin-bottom:16px">
        <h3 style="margin-top:0">Gry – włączanie i wyłączanie</h3>
        <p class="muted" style="font-size:13px;margin:-4px 0 12px">Działa od razu, bez zapisywania. Wyłączona gra nie przyjmuje nowych stawek, a gracze widzą informację, że jest chwilowo wyłączona. Kto ma trwającą grę (np. odkryte pola w Minach), może ją dokończyć.</p>
        <div class="onoff-list">${GAMES.map((g) => `<div class="onoff-row"><b>${esc(g.name)}</b>
          <button type="button" class="onoff" data-game="${g.id}" role="switch"></button></div>`).join('')}</div>
      </div>
      <form id="cpj" class="card" style="max-width:560px;margin-bottom:16px">
        <h3 style="margin-top:0">Coin Pusher – wspólny jackpot</h3>
        <div id="cpj-info" class="muted" style="font-size:13px;margin:-4px 0 12px">Ładowanie…</div>
        <div class="field"><label>Pula teraz<span class="dim">ŻK · tyle wygra najbliższy zwycięzca (plus 1% jego monety)</span></label>
          <input class="input" type="number" name="pool" min="0" max="10000000" step="0.01"></div>
        <div class="field"><label>Pula startowa po wygranej<span class="dim">ŻK · od tej kwoty pula rośnie na nowo</span></label>
          <input class="input" type="number" name="start" min="0" max="10000000" step="0.01"></div>
        <p class="muted" style="font-size:13px;margin:-4px 0 14px">Pula rośnie sama o 1% każdej wrzuconej monety. Podniesienie puli to dodatkowe żetony od kasyna – gracze widzą nową kwotę od razu.</p>
        <button class="btn btn-blue" type="submit">Zapisz jackpot</button>
      </form>
      <form id="st" class="card" style="max-width:560px">
        ${num('startBalance', 'Żetony na start dla nowego konta', 'ŻK')}
        ${num('hourlyBonus', 'Bonus godzinny (stały, bez mnożnika VIP)', 'ŻK · 0 = wyłączony')}
        ${num('dailyBonus', 'Bonus dzienny (podstawa)', 'ŻK · 0 = wyłączony')}
        ${num('weeklyBonus', 'Bonus tygodniowy (podstawa)', 'ŻK · 0 = wyłączony')}
        ${num('monthlyBonus', 'Bonus miesięczny (podstawa)', 'ŻK · 0 = wyłączony')}
        <p class="muted" style="font-size:13px;margin:-4px 0 14px">Przy bonusie dziennym, tygodniowym i miesięcznym gracz dostaje podstawę × mnożnik swojego poziomu VIP (od ×1 do ×12). Bonus godzinny jest taki sam dla wszystkich.</p>
        ${num('rakebackPct', 'Rakeback co tydzień', '% obrotu z zeszłego tygodnia · 0 = wyłączony · maks. 2 · w każdej grze najwyżej połowa jej przewagi kasyna (blackjack 0,25%, gry z 1% przewagi 0,5%)', '0.01')}
        ${num('minBet', 'Minimalna stawka (domyślna dla wszystkich gier)', 'ŻK')}
        ${num('maxBet', 'Maksymalna stawka (domyślna dla wszystkich gier)', 'ŻK')}
        ${num('prestigeCost', 'Koszt prestiżu', 'ŻK · gracz płaci tyle, by wyzerować statystyki i dostać odznakę (wymaga VIP Władca Piekieł)')}
        ${num('prestigeReward', 'Nagroda za prestiż', 'ŻK × poziom prestiżu · wypłacana jednorazowo (0 = brak)')}
        ${num('achRewardMult', 'Mnożnik nagród za osiągnięcia', '× · zwykłe 100, rzadkie 500, epickie 2000, legendarne 10 000 ŻK razy mnożnik (0 = bez nagród)')}
        <label class="check" style="margin:6px 0 18px"><input type="checkbox" name="registrationOpen" ${s.registrationOpen ? 'checked' : ''}> Rejestracja nowych kont otwarta</label>

        <h3 style="margin-top:8px">Ochrona przed multikontami</h3>
        <label class="check" style="margin:0 0 6px"><input type="checkbox" name="requireApproval" ${s.requireApproval ? 'checked' : ''}> Nowe konta wymagają akceptacji administratora</label>
        <p class="muted" style="font-size:13px;margin:0 0 14px">Do czasu akceptacji konto nie może grać ani odbierać bonusów, a żetony powitalne dostaje dopiero po akceptacji.</p>
        <div class="field"><label>Maks. kont na jednym urządzeniu<span class="dim">0 = bez limitu</span></label>
          <input class="input" type="number" name="maxAccountsPerDevice" min="0" step="1" value="${s.maxAccountsPerDevice}"></div>
        <div class="field"><label>Maks. nowych kont z jednego adresu IP na dobę<span class="dim">0 = bez limitu</span></label>
          <input class="input" type="number" name="maxRegistrationsPerIp" min="0" step="1" value="${s.maxRegistrationsPerIp}"></div>
        <p class="muted" style="font-size:13px;margin:-4px 0 18px">Urządzenie rozpoznajemy po identyfikatorze zapisanym w przeglądarce (da się go obejść trybem prywatnym), dlatego najpewniejsza jest akceptacja kont. W zakładce „Gracze” konta z tym samym urządzeniem lub IP są oznaczone.</p>

        <h3 style="margin-top:8px">Wyzwania tygodniowe – nagrody</h3>
        <p class="muted" style="font-size:13px;margin:-4px 0 12px">Top 3 każdej kategorii dostaje nagrody automatycznie po zakończeniu tygodnia (poniedziałek 00:00). Remis = to samo miejsce i ta sama nagroda dla każdego. 0 = bez nagrody.</p>
        <div class="ch-prizes-adm" style="margin-bottom:18px">
          ${[['mult', 'Największy mnożnik'], ['win', 'Największa wygrana'], ['loss', 'Najwięcej przegrane']].map(([k, n]) => {
            const p = Array.isArray(s.challengePrizes?.[k]) ? s.challengePrizes[k] : [s.challengePrizes?.[k] ?? 0, 0, 0];
            return `<div class="field" style="margin:0"><label>${n}<span class="dim">ŻK za 1. / 2. / 3. miejsce</span></label>
              <div class="ch-prize-row">${[0, 1, 2].map((i) => `<input class="input" type="number" min="0" step="any" data-prize="${k}" data-place="${i}" value="${p[i] ?? 0}" aria-label="${n} – ${i + 1}. miejsce" placeholder="${i + 1}.">`).join('')}</div></div>`;
          }).join('')}
        </div>

        <h3 style="margin-top:8px">Kredyty</h3>
        <label class="check" style="margin:0 0 10px"><input type="checkbox" name="loansEnabled" ${s.loansEnabled ? 'checked' : ''}> Gracze mogą brać kredyty</label>
        <div class="field"><label>Kara za spóźnienie ze spłatą<span class="dim">% kwoty kredytu, doliczana raz</span></label>
          <input class="input" type="number" name="loanLateFeePct" min="0" max="200" step="any" value="${s.loanLateFeePct}"></div>
        <p class="muted" style="font-size:13px;margin:-4px 0 18px">Gracz bierze kredyt sam, bez akceptacji – do limitu i z oprocentowaniem wynikającym z jego zdolności kredytowej (punkty za szybkie spłaty). Spłaty, przedłużenia i umorzenia znajdziesz w zakładce „Kredyty”.</p>

        <h3 style="margin-top:8px">Reklamy (Google AdSense)</h3>
        <p class="muted" style="font-size:13px;margin:-4px 0 12px">Najpierw załóż konto AdSense i dodaj w nim tę stronę. Identyfikatory znajdziesz w panelu AdSense: wydawca – Konto → Informacje o koncie, jednostka – Reklamy → Według jednostki reklamowej. Banery pokazują się tylko na stronie głównej, w Promocjach i w Klubie VIP – nigdy w trakcie gry.</p>
        <label class="check" style="margin:0 0 10px"><input type="checkbox" name="adsEnabled" ${s.adsEnabled ? 'checked' : ''}> Reklamy włączone</label>
        <div class="field"><label>Identyfikator wydawcy<span class="dim">np. ca-pub-1234567890123456</span></label>
          <input class="input" name="adsClient" value="${esc(s.adsClient || '')}" placeholder="ca-pub-…" autocomplete="off" spellcheck="false"></div>
        <div class="field"><label>Jednostka reklamowa (baner)<span class="dim">same cyfry · puste = bez banerów</span></label>
          <input class="input" name="adsSlot" value="${esc(s.adsSlot || '')}" placeholder="1234567890" inputmode="numeric" autocomplete="off"></div>
        <label class="check" style="margin:0 0 6px"><input type="checkbox" name="adsTest" ${s.adsTest ? 'checked' : ''}> Tryb testowy (reklamy próbne, bez zarabiania – do sprawdzenia, czy działa)</label>
        <label class="check" style="margin:6px 0 10px"><input type="checkbox" name="adsRewardEnabled" ${s.adsRewardEnabled ? 'checked' : ''}> Reklama za żetony (wymaga zgody Google na reklamy w grach H5)</label>
        ${num('adsReward', 'Nagroda za obejrzenie reklamy', 'ŻK')}
        <div class="field"><label>Maks. reklam za żetony na dobę<span class="dim">na gracza</span></label>
          <input class="input" type="number" name="adsRewardDaily" min="0" max="50" step="1" value="${s.adsRewardDaily}"></div>
        <div class="field"><label>Przerwa między reklamami<span class="dim">minuty</span></label>
          <input class="input" type="number" name="adsRewardGap" min="0" max="1440" step="1" value="${s.adsRewardGap}"></div>
        <p class="muted" style="font-size:13px;margin:-4px 0 18px">Po zmianie gracze widzą nowe ustawienia po odświeżeniu strony.</p>

        <h3 style="margin-top:8px">Limity stawek w grach</h3>
        <p class="muted" style="font-size:13px;margin:-4px 0 12px">Zostaw puste pole, żeby gra używała stawki domyślnej (${fmt(s.minBet * 100)} – ${fmt(s.maxBet * 100)} ŻK). W ruletce limit dotyczy łącznej stawki na stole w jednym spinie.</p>
        <div class="table-wrap" style="background:var(--bg);margin-bottom:18px"><table class="tbl limits-tbl">
          <thead><tr><th>Gra</th><th>Min. stawka (ŻK)</th><th>Maks. stawka (ŻK)</th></tr></thead>
          <tbody>${GAMES.map((g) => {
            const l = s.gameLimits?.[g.id] ?? {};
            return `<tr><td><b>${esc(g.name)}</b></td>
              <td><input class="input" type="number" step="any" min="0.01" data-g="${g.id}" data-k="minBet" value="${l.minBet ?? ''}" placeholder="${fmt(s.minBet * 100)}"></td>
              <td><input class="input" type="number" step="any" min="0.01" data-g="${g.id}" data-k="maxBet" value="${l.maxBet ?? ''}" placeholder="${fmt(s.maxBet * 100)}"></td></tr>`;
          }).join('')}</tbody></table></div>
        <button class="btn btn-blue btn-lg" type="submit">Zapisz ustawienia</button>
      </form>`;
    const paint = () => $$('.onoff').forEach((b) => {
      const on = !offList().includes(b.dataset.game);
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
      b.textContent = on ? 'Włączona' : 'Wyłączona';
    });
    paint();
    $$('.onoff').forEach((b) => (b.onclick = async () => {
      const on = !offList().includes(b.dataset.game);
      const name = GAMES.find((g) => g.id === b.dataset.game)?.name;
      if (on && !(await ask(`Wyłączyć grę „${name}”? Gracze nie będą mogli postawić nowych stawek.`, { title: 'Wyłączanie gry', ok: 'Wyłącz', danger: true }))) return;
      b.disabled = true;
      try {
        const r = await api('/admin/games/toggle', { game: b.dataset.game, enabled: !on });
        state.config = { ...state.config, disabledGames: r.disabledGames };
        toast(`${name}: ${on ? 'wyłączona' : 'włączona'}`, 'ok');
      } catch (ex) { toast(ex.message, 'err'); } finally { b.disabled = false; paint(); }
    }));
    const cpj = $('#cpj');
    const cpjPaint = (j) => {
      cpj.pool.value = (j.pool / 100).toFixed(2); cpj.start.value = (j.start / 100).toFixed(2);
      $('#cpj-info').innerHTML = `Trafiony ${j.hits} ${j.hits === 1 ? 'raz' : 'razy'}${j.lastAmount ? ` · ostatnio <b>${esc(j.lastUser || '—')}</b> – ${fmt(j.lastAmount)} ŻK, ${ago(j.lastAt)}` : ''}
        · wpłaty graczy do puli ${fmt(j.fed)} ŻK · wypłacone ${fmt(j.paid)} ŻK`;
    };
    api('/admin/coinpush/jackpot', {}).then(cpjPaint).catch((ex) => { $('#cpj-info').textContent = ex.message; });
    cpj.onsubmit = async (e) => {
      e.preventDefault();
      const pool = Number(cpj.pool.value), start = Number(cpj.start.value);
      if (!(pool >= 0) || !(start >= 0)) { toast('Podaj kwoty w ŻK (0 lub więcej)', 'err'); return; }
      try {
        cpjPaint(await api('/admin/coinpush/jackpot', { pool, start }));
        toast(`Jackpot ustawiony: ${fmt(Math.round(pool * 100))} ŻK`, 'ok');
      } catch (ex) { toast(ex.message, 'err'); }
    };
    $('#s-reset-all').onclick = () => resetStatsModal(null);
    $('#st').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const payload = {};
      for (const k of ['startBalance', 'hourlyBonus', 'dailyBonus', 'weeklyBonus', 'monthlyBonus', 'minBet', 'maxBet', 'prestigeCost', 'prestigeReward', 'achRewardMult', 'rakebackPct', 'maxAccountsPerDevice', 'maxRegistrationsPerIp', 'loanLateFeePct']) payload[k] = Number(f[k].value);
      payload.loansEnabled = f.loansEnabled.checked;
      for (const k of ['adsEnabled', 'adsTest', 'adsRewardEnabled']) payload[k] = f[k].checked;
      payload.adsClient = f.adsClient.value.trim();
      payload.adsSlot = f.adsSlot.value.trim();
      for (const k of ['adsReward', 'adsRewardDaily', 'adsRewardGap']) payload[k] = Number(f[k].value);
      payload.challengePrizes = {};
      $$('[data-prize]', f).forEach((inp) => { (payload.challengePrizes[inp.dataset.prize] ||= [0, 0, 0])[+inp.dataset.place] = Number(inp.value) || 0; });
      payload.requireApproval = f.requireApproval.checked;
      payload.registrationOpen = f.registrationOpen.checked;
      payload.gameLimits = {};
      $$('.limits-tbl input', f).forEach((inp) => {
        if (inp.value.trim() === '') return;
        (payload.gameLimits[inp.dataset.g] ??= {})[inp.dataset.k] = Number(inp.value);
      });
      try {
        await api('/admin/settings', { settings: payload });
        state.config = await api('/config');
        toast('Ustawienia zapisane', 'ok');
        settings();
      } catch (ex) { toast(ex.message, 'err'); }
    };
  }
})();
