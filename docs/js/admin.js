/* Diabełskie Kasyno – panel administratora. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, amt, pln, esc, ago, dateTime, $, $$, route, openModal, state, setUser, gameName, TX_TYPES, betDesc, GAMES } = App;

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
        <button data-t="tx">${I.list}Transakcje</button>
        <button data-t="settings">${I.cog}Ustawienia</button>
      </div>
      <div id="ad-body"></div>`;
    const show = (t) => {
      tab = t;
      $$('#ad-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.t === t));
      $('#ad-body').innerHTML = '<div class="empty">Ładowanie…</div>';
      ({ overview, users, tx: transactions, settings })[t]().catch((e) => toast(e.message, 'err'));
    };
    $$('#ad-tabs button').forEach((b) => (b.onclick = () => show(b.dataset.t)));
    show(tab);
  });

  const body = () => $('#ad-body');
  const signed = (c) => `<span class="${c >= 0 ? 'pos' : 'neg'}">${c >= 0 ? '+' : ''}${fmt(c)}</span>`;

  // ───────── przegląd ─────────
  async function overview() {
    const s = await api('/admin/stats');
    const stat = (k, v, sub = '') => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
    body().innerHTML = `
      <div class="stats-grid">
        ${stat('Gracze', s.users, `${s.online} online teraz`)}
        ${stat('Żetony w obiegu', coin() + fmt(s.totalBalance), '≈ ' + pln(s.totalBalance))}
        ${stat('Wydane przez admina / bonusy', coin() + fmt(s.minted), '≈ ' + pln(s.minted))}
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
    body().innerHTML = `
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
          <td><b>${esc(u.username)}</b> ${u.is_admin ? '<span class="badge admin">admin</span>' : ''} ${u.is_blocked ? '<span class="badge blocked">zablokowany</span>' : ''} ${online ? '<span class="badge online">online</span>' : ''}</td>
          <td class="num"><b>${amt(u.balance)}</b><div class="dim" style="font-size:12px">≈ ${pln(u.balance)}</div></td>
          <td class="num">${amt(u.wagered)}</td>
          <td class="num">${signed(u.profit)}</td>
          <td class="num">${u.rounds}</td>
          <td class="muted">${u.last_seen ? ago(u.last_seen) : '–'}</td>
          <td><div class="row-actions">
            <button class="btn btn-green btn-sm" data-a="balance" data-id="${u.id}">${I.wallet}Żetony</button>
            <button class="btn btn-sm" data-a="more" data-id="${u.id}">Więcej</button>
          </div></td></tr>`;
      }).join('') || '<tr><td colspan="7" class="empty">Brak graczy.</td></tr>';
    };
    draw();
    $('#u-search').oninput = draw;
    $('#u-add').onclick = addUserModal;
    $('#u-rows').onclick = (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const u = list.find((x) => x.id === +b.dataset.id);
      if (b.dataset.a === 'balance') balanceModal(u);
      if (b.dataset.a === 'more') moreModal(u);
    };
  }

  function balanceModal(u) {
    let mode = 'add';
    openModal({
      title: `Żetony: ${esc(u.username)}`, icon: I.wallet,
      body: `
        <div class="stat" style="background:var(--bg);margin-bottom:14px"><div class="k">Obecne saldo</div>
          <div class="v">${coin()}${fmt(u.balance)}</div><div class="s">≈ ${pln(u.balance)}</div></div>
        <div class="seg" id="b-mode" style="margin-bottom:14px">
          <button data-m="add" class="active">Dodaj</button><button data-m="sub">Odejmij</button><button data-m="set">Ustaw saldo</button>
        </div>
        <form id="b-form">
          <div class="form-error hidden"></div>
          <div class="field"><label>Kwota (ŻK) <span class="dim" id="b-pln"></span></label>
            <div class="input-wrap"><input class="input" id="b-amount" type="number" step="0.5" min="0" required><span class="suffix">${coin()}</span></div></div>
          <div class="chips" style="margin:-4px 0 14px">${[10, 50, 100, 200, 500, 1000].map((v) => `<button type="button" class="btn btn-sm" data-q="${v}">+${v}</button>`).join('')}</div>
          <div class="field"><label>Notatka (opcjonalnie)</label><input class="input" id="b-note" maxlength="200" placeholder="np. wpłata 20 zł gotówką"></div>
          <div class="stat-pill" style="margin-bottom:14px"><span class="muted">Nowe saldo</span><span id="b-new"></span></div>
          <button class="btn btn-green btn-block btn-lg" type="submit">Zapisz</button>
        </form>`,
      onMount(modal, close) {
        const input = $('#b-amount', modal);
        const calc = () => {
          const c = Math.round((Number(input.value) || 0) * 100);
          const nb = mode === 'set' ? c : mode === 'add' ? u.balance + c : u.balance - c;
          $('#b-new', modal).innerHTML = `${amt(nb, nb < 0 ? 'neg' : '')} <span class="dim" style="font-weight:500">(≈ ${pln(nb)})</span>`;
          $('#b-pln', modal).textContent = '≈ ' + pln(c);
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

  function moreModal(u) {
    const self = u.id === state.user.id;
    openModal({
      title: esc(u.username), icon: I.user, wide: true,
      body: `
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px">
          <button class="btn btn-sm" data-a="admin" ${self ? 'disabled' : ''}>${I.shield}${u.is_admin ? 'Odbierz admina' : 'Nadaj admina'}</button>
          <button class="btn btn-sm ${u.is_blocked ? '' : 'btn-red'}" data-a="block" ${self ? 'disabled' : ''}>${u.is_blocked ? 'Odblokuj konto' : 'Zablokuj konto'}</button>
          <button class="btn btn-sm" data-a="pass">${I.key}Ustaw nowe hasło</button>
        </div>
        <form id="m-pass" class="hidden" style="display:flex;gap:8px;margin-bottom:16px">
          <input class="input" name="p" type="text" minlength="4" placeholder="Nowe hasło (min. 4 znaki)" required>
          <button class="btn btn-blue" type="submit">Zapisz</button>
        </form>
        <div class="label" style="margin-bottom:8px">Ostatnie gry</div>
        <div class="table-wrap" id="m-bets" style="background:var(--bg)"><div class="empty">Ładowanie…</div></div>
        <div class="label" style="margin:16px 0 8px">Korekty salda</div>
        <div class="table-wrap" id="m-tx" style="background:var(--bg)"><div class="empty">Ładowanie…</div></div>`,
      onMount(modal, close) {
        modal.querySelector('[data-a="admin"]').onclick = async () => {
          try { await api(`/admin/users/${u.id}/flags`, { isAdmin: !u.is_admin }); toast('Zapisano', 'ok'); close(); users(); } catch (e) { toast(e.message, 'err'); }
        };
        modal.querySelector('[data-a="block"]').onclick = async () => {
          if (!u.is_blocked && !confirm(`Zablokować konto ${u.username}? Gracz zostanie wylogowany.`)) return;
          try { await api(`/admin/users/${u.id}/flags`, { isBlocked: !u.is_blocked }); toast('Zapisano', 'ok'); close(); users(); } catch (e) { toast(e.message, 'err'); }
        };
        modal.querySelector('[data-a="pass"]').onclick = () => $('#m-pass', modal).classList.toggle('hidden');
        $('#m-pass', modal).onsubmit = async (e) => {
          e.preventDefault();
          try { await api(`/admin/users/${u.id}/password`, { password: e.target.p.value }); toast('Hasło zmienione', 'ok'); e.target.classList.add('hidden'); } catch (ex) { toast(ex.message, 'err'); }
        };
        api(`/admin/bets?user=${u.id}`).then(({ bets }) => {
          $('#m-bets', modal).innerHTML = bets.length ? `<table class="tbl"><thead><tr><th>Gra</th><th>Wynik</th><th class="num">Stawka</th><th class="num">Zysk</th><th>Kiedy</th></tr></thead><tbody>
            ${bets.slice(0, 30).map((b) => `<tr><td>${esc(gameName(b.game))}</td><td>${betDesc(b)}</td><td class="num">${fmt(b.bet)}</td><td class="num">${signed(b.payout - b.bet)}</td><td class="muted">${dateTime(b.created_at)}</td></tr>`).join('')}
            </tbody></table>` : '<div class="empty">Brak gier.</div>';
        });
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
        <div class="field"><label>Hasło</label><input class="input" name="p" type="text" required minlength="4"></div>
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
      $('#tx-rows').innerHTML = rows.map((t) => `<tr><td class="muted">${dateTime(t.created_at)}</td><td><b>${esc(t.username)}</b></td>
        <td>${TX_TYPES[t.type] ?? esc(t.type)}</td><td class="muted">${esc(t.game ? gameName(t.game) : t.note ?? '')}</td>
        <td class="num">${signed(t.amount)}</td><td class="num">${fmt(t.balance_after)}</td><td>${esc(t.admin_name ?? '')}</td></tr>`).join('')
        || '<tr><td colspan="7" class="empty">Brak transakcji.</td></tr>';
    };
    $('#tx-bets').onchange = draw;
    draw();
  }

  // ───────── ustawienia ─────────
  async function settings() {
    const { settings: s } = await api('/admin/settings');
    const num = (k, label, hint, step = 'any') => `<div class="field"><label>${label}<span class="dim">${hint}</span></label>
      <input class="input" type="number" name="${k}" step="${step}" min="0" value="${s[k]}"></div>`;
    body().innerHTML = `
      <form id="st" class="card" style="max-width:560px">
        ${num('startBalance', 'Żetony na start dla nowego konta', 'ŻK')}
        ${num('dailyBonus', 'Bonus dzienny', 'ŻK · 0 = wyłączony')}
        ${num('minBet', 'Minimalna stawka (domyślna dla wszystkich gier)', 'ŻK')}
        ${num('maxBet', 'Maksymalna stawka (domyślna dla wszystkich gier)', 'ŻK')}
        ${num('chipValuePln', 'Umowna wartość 1 ŻK', 'zł', '0.01')}
        <label class="check" style="margin:6px 0 18px"><input type="checkbox" name="registrationOpen" ${s.registrationOpen ? 'checked' : ''}> Rejestracja nowych kont otwarta</label>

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
    $('#st').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const payload = {};
      for (const k of ['startBalance', 'dailyBonus', 'minBet', 'maxBet', 'chipValuePln']) payload[k] = Number(f[k].value);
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
