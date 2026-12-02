/* Diabełskie Kasyno – powiadomienia, czat przy stołach, wyzwania tygodniowe, statystyki i osiągnięcia. */
'use strict';

const Social = (() => {
  const { I, api, toast, coin, fmt, amt, esc, dateTime, ago, $, $$, route, onLeave, state, requireLogin, gameName, authModal } = App;

  // ───────── powiadomienia (dzwonek) ─────────
  let lastUnread = null;
  function setUnread(n) {
    if (!state.user) return;
    state.user.unread = n;
    const b = $('#bell-btn');
    if (b) b.innerHTML = `${I.bell}${n ? `<span class="bell-dot">${n > 9 ? '9+' : n}</span>` : ''}`;
  }
  function itemHtml(n) {
    return `<a class="nt-item${n.read ? '' : ' unread'}" data-id="${n.id}" href="${esc(n.link || '#')}">
      <div class="nt-title">${esc(n.title)}</div>${n.body ? `<div class="nt-body">${esc(n.body)}</div>` : ''}<div class="nt-at">${ago(n.at)}</div></a>`;
  }
  async function openBell() {
    let box = $('#nt-pop');
    if (box) { box.outerHTML = ''; return; }
    box = document.createElement('div');
    box.id = 'nt-pop';
    box.className = 'nt-pop';
    box.innerHTML = '<div class="empty">Ładowanie…</div>';
    document.body.appendChild(box);
    const close = (e) => { if (!box.contains(e.target) && e.target.closest('#bell-btn') === null) { box.outerHTML = ''; document.removeEventListener('pointerdown', close, true); } };
    document.addEventListener('pointerdown', close, true);
    try {
      const d = await api('/notifications');
      box.innerHTML = `<div class="nt-head"><b>Powiadomienia</b>${d.unread ? '<button class="btn btn-sm btn-ghost" id="nt-all">Oznacz wszystkie</button>' : ''}</div>
        <div class="nt-list">${d.items.length ? d.items.map(itemHtml).join('') : '<div class="empty">Na razie nic nowego.</div>'}</div>`;
      $('#nt-all', box)?.addEventListener('click', async () => { const r = await api('/notifications/read', {}); setUnread(r.unread); lastUnread = 0; box.outerHTML = ''; });
      $$('.nt-item', box).forEach((a) => a.addEventListener('click', async () => {
        if (a.classList.contains('unread')) { const r = await api('/notifications/read', { id: +a.dataset.id }); setUnread(r.unread); lastUnread = r.unread; }
        box.outerHTML = '';
        document.removeEventListener('pointerdown', close, true);
      }));
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  /** Co 30 s: nowe powiadomienia → licznik na dzwonku i krótki komunikat. */
  async function pollNotifications() {
    if (!state.user || document.hidden) return;
    try {
      const d = await api('/notifications');
      if (lastUnread !== null && d.unread > lastUnread) {
        const fresh = d.items.filter((n) => !n.read)[0];
        if (fresh) { toast(fresh.title, 'ok'); Sound.play('bonus'); }
      }
      lastUnread = d.unread;
      setUnread(d.unread);
    } catch { /* ignoruj */ }
  }
  setInterval(pollNotifications, 30000);
  setTimeout(pollNotifications, 3000);

  // ───────── czat przy stołach ─────────
  /** Montuje czat w kontenerze. Zwraca funkcję sprzątającą. */
  function chat(container, room) {
    container.innerHTML = `<div class="chat">
      <div class="chat-head">${I.users}<b>Czat stołu</b><span class="dim" id="chat-n"></span></div>
      <div class="chat-list" id="chat-list"><div class="empty">Brak wiadomości – napisz pierwszy!</div></div>
      <form class="chat-form" id="chat-form"><input class="input" id="chat-in" maxlength="200" placeholder="${state.user ? 'Napisz coś…' : 'Zaloguj się, aby pisać'}" autocomplete="off">
        <button class="btn btn-blue" type="submit" aria-label="Wyślij">${I.right}</button></form></div>`;
    const list = $('#chat-list', container);
    let last = 0, alive = true, msgs = [];
    const draw = (add) => {
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      msgs = msgs.concat(add).slice(-80);
      list.innerHTML = msgs.length ? msgs.map((m) => `<div class="chat-msg${m.mine ? ' mine' : ''}" data-id="${m.id}">
          <button type="button" class="chat-u${m.admin ? ' admin' : ''}" data-user="${esc(m.username)}" title="Profil gracza">${esc(m.username)}</button><span class="chat-t">${esc(m.body)}</span>
          <span class="chat-at">${new Date(m.at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</span>
          ${state.user?.isAdmin ? `<button class="chat-del" data-del="${m.id}" title="Usuń wiadomość">×</button>` : ''}</div>`).join('')
        : '<div class="empty">Brak wiadomości – napisz pierwszy!</div>';
      if (atBottom || add.some((m) => m.mine)) list.scrollTop = list.scrollHeight;
      $('#chat-n', container).textContent = msgs.length ? ` · ${msgs.length}` : '';
    };
    const take = (arr) => { const fresh = arr.filter((m) => m.id > last); if (fresh.length) { last = fresh[fresh.length - 1].id; draw(fresh); if (msgs.length && fresh.some((m) => !m.mine)) Sound.play('click'); } };
    async function load() {
      if (!alive || document.hidden) return;
      try { const d = await api('/chat/list', { room, after: last }); take(d.messages); } catch { /* ignoruj */ }
    }
    const timer = setInterval(load, 2500);
    load();
    $('#chat-form', container).onsubmit = async (e) => {
      e.preventDefault();
      if (!requireLogin()) return;
      const inp = $('#chat-in', container), body = inp.value.trim();
      if (!body) return;
      inp.value = '';
      try { const d = await api('/chat/send', { room, body, after: last }); take(d.messages); }
      catch (ex) { toast(ex.message, 'err'); inp.value = body; }
    };
    list.addEventListener('click', async (e) => {
      const id = e.target.closest('[data-del]')?.dataset.del;
      if (!id) return;
      try { await api('/admin/chat/delete', { id: +id }); msgs = msgs.filter((m) => m.id !== +id); draw([]); } catch (ex) { toast(ex.message, 'err'); }
    });
    return () => { alive = false; clearInterval(timer); };
  }

  // ───────── wyzwania tygodniowe ─────────
  const rund = (n) => { n = Number(n); const d = n % 10, t = n % 100; return `${n} ${n === 1 ? 'runda' : d >= 2 && d <= 4 && (t < 12 || t > 14) ? 'rundy' : 'rund'}`; };
  const fmtVal = (kind, v) => (kind === 'mult' ? `×${Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}` : kind === 'rounds' ? rund(v) : `${fmt(v)} ŻK`);
  function left(ms) {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    return d ? `${d} d ${h} godz.` : `${h} godz. ${m % 60} min`;
  }
  route('challenges', async (view) => {
    view.innerHTML = `<h1 class="page-title">${I.trophy}Wyzwania tygodniowe</h1><div id="ch-body"><div class="empty">Ładowanie…</div></div>`;
    try {
      const d = await api('/challenges');
      $('#ch-body').innerHTML = `
        <div class="card ch-top"><div><b>Tydzień ${new Date(d.weekStart).toLocaleDateString('pl-PL')} – ${new Date(d.weekEnd - 1).toLocaleDateString('pl-PL')}</b>
          <div class="muted">Koniec za ${left(d.weekEnd - Date.now())}. Nagrody trafiają automatycznie na konto zwycięzców po zakończeniu tygodnia.</div></div></div>
        <div class="ch-grid">${d.kinds.map((k) => `<div class="card ch-card">
          <div class="ch-h"><h3>${esc(k.name)}</h3>${Number(k.prize) > 0 ? `<span class="badge online">${coin()} ${fmt(Number(k.prize) * 100)} ŻK</span>` : ''}</div>
          <p class="dim" style="margin:-4px 0 10px;font-size:13px">${esc(k.desc)}</p>
          ${k.top.length ? `<ol class="ch-list">${k.top.map((t, i) => `<li class="${t.mine ? 'mine' : ''}"><span class="ch-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
            <button type="button" class="ch-name plink" data-user="${esc(t.username)}">${esc(t.username)}</button><b>${fmtVal(k.kind, t.value)}</b></li>`).join('')}</ol>` : '<div class="empty">Jeszcze nikt nie zagrał w tym tygodniu.</div>'}
          ${k.me && k.me.rank > 10 ? `<div class="ch-me">Twoje miejsce: <b>${k.me.rank}</b> · ${fmtVal(k.kind, k.me.value)}</div>` : ''}
        </div>`).join('')}</div>
        ${d.last.length ? `<div class="section"><div class="section-head"><h2>${I.crown}Zwycięzcy poprzedniego tygodnia</h2></div>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Wyzwanie</th><th>Zwycięzca</th><th class="num">Wynik</th><th class="num">Nagroda</th></tr></thead><tbody>
          ${d.last.map((l) => `<tr><td>${esc(l.name)}</td><td><button type="button" class="plink" data-user="${esc(l.username)}">${esc(l.username)}</button></td><td class="num">${fmtVal(l.kind, l.value)}</td><td class="num">${l.amount ? amt(l.amount) : '–'}</td></tr>`).join('')}
          </tbody></table></div></div>` : ''}`;
    } catch (e) { $('#ch-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  });

  // ───────── osiągnięcia ─────────
  function achGrid(list) {
    return `<div class="ach-grid">${list.map((a) => `<div class="ach${a.unlockedAt ? ' got' : ''}" title="${esc(a.desc)}">
      <div class="ach-icon">${a.icon}</div><div class="ach-txt"><b>${esc(a.name)}</b><span>${esc(a.desc)}</span>
      <small>${a.unlockedAt ? `zdobyte ${dateTime(a.unlockedAt)}` : 'jeszcze nie'} · ma ${a.pct}% graczy</small></div></div>`).join('')}</div>`;
  }
  route('achievements', async (view) => {
    if (!state.user) { view.innerHTML = `<h1 class="page-title">${I.star}Osiągnięcia</h1><div class="card"><p class="muted">Zaloguj się, aby zbierać odznaki.</p><button class="btn btn-green" id="ac-login">Zaloguj się</button></div>`; $('#ac-login').onclick = () => authModal('login'); return; }
    view.innerHTML = `<h1 class="page-title">${I.star}Osiągnięcia</h1><div id="ac-body"><div class="empty">Ładowanie…</div></div>`;
    try {
      const d = await api('/achievements', {});
      const got = d.achievements.filter((a) => a.unlockedAt).length;
      $('#ac-body').innerHTML = `<div class="card ach-sum"><b>${got} / ${d.achievements.length}</b> odznak zdobytych
        <div class="cr-bar" style="margin-top:8px"><i style="width:${(got / d.achievements.length) * 100}%"></i></div></div>${achGrid(d.achievements)}`;
    } catch (e) { $('#ac-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  });
  /** Odznaki w profilu. */
  async function badges(el, user) {
    try {
      const d = await api('/achievements', user ? { user } : {});
      const got = d.achievements.filter((a) => a.unlockedAt);
      el.innerHTML = got.length ? `<div class="badge-row">${got.map((a) => `<span class="badge-ico" title="${esc(a.name)} – ${esc(a.desc)}">${a.icon}</span>`).join('')}</div>`
        : '<div class="dim">Jeszcze bez odznak – <a href="#/achievements">zobacz, co można zdobyć</a>.</div>';
    } catch { el.innerHTML = ''; }
  }

  // ───────── statystyki gracza ─────────
  /** Wykres salda: jedna linia, siatka w tle, podpowiedź z kwotą po najechaniu. */
  function balanceChart(el, pts) {
    if (pts.length < 2) { el.innerHTML = '<div class="empty">Za mało danych – zagraj kilka dni, a pojawi się wykres.</div>'; return; }
    const W = Math.max(280, Math.round(el.clientWidth - 36)), H = 220, L = 56, R = 12, T = 12, B = 28;   // rysujemy w rzeczywistej szerokości – napisy w normalnym rozmiarze
    const vals = pts.map((p) => p.balance / 100);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.08; lo = Math.max(0, lo - pad); hi += pad;
    const x = (i) => L + (i * (W - L - R)) / (pts.length - 1), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const ticks = [0, 0.5, 1].map((t) => lo + t * (hi - lo));
    const label = (d) => new Date(d + 'T12:00').toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    el.innerHTML = `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="bal-chart" role="img" aria-label="Saldo na koniec dnia, ostatnie 30 dni">
      ${ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end" class="ax">${Math.round(t).toLocaleString('pl-PL')}</text>`).join('')}
      <text x="${L}" y="${H - 8}" class="ax">${label(pts[0].day)}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" class="ax">${label(pts[pts.length - 1].day)}</text>
      <polyline points="${vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')}" class="line"/>
      <line class="cross hidden" y1="${T}" y2="${H - B}"/><circle class="dot hidden" r="5"/>
      <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" class="hit"/></svg>
      <div class="chart-tip hidden"></div></div>`;
    const svg = $('svg', el), tip = $('.chart-tip', el), cross = $('.cross', svg), dot = $('.dot', svg);
    const move = (e) => {
      const r = svg.getBoundingClientRect(), sx = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round(((sx - L) / (W - L - R)) * (pts.length - 1))));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(vals[i]));
      [cross, dot, tip].forEach((n) => n.classList.remove('hidden'));
      tip.innerHTML = `<b>${fmt(pts[i].balance)} ŻK</b><span>${new Date(pts[i].day + 'T12:00').toLocaleDateString('pl-PL')}</span>`;
      const px = (x(i) / W) * r.width;
      tip.style.left = Math.min(r.width - 130, Math.max(0, px - 65)) + 'px';
      tip.style.top = Math.max(0, (y(vals[i]) / H) * r.height - 56) + 'px';
    };
    $('.hit', svg).addEventListener('pointermove', move);
    $('.hit', svg).addEventListener('pointerleave', () => [cross, dot, tip].forEach((n) => n.classList.add('hidden')));
  }
  route('stats', async (view) => {
    if (!requireLogin()) { view.innerHTML = '<div class="card">Zaloguj się, aby zobaczyć statystyki.</div>'; return; }
    view.innerHTML = `<h1 class="page-title">${I.list}Statystyki</h1><div id="st-body"><div class="empty">Ładowanie…</div></div>`;
    try {
      const d = await api('/stats');
      const t = d.totals, profit = t.payout - t.bet;
      const fav = d.games[0];
      $('#st-body').innerHTML = `
        <div class="stats-grid">
          <div class="stat"><div class="k">Rozegrane rundy</div><div class="v">${t.rounds}</div><div class="s">${t.rounds ? `wygrane ${Math.round((t.wins / t.rounds) * 100)}%` : ''}</div></div>
          <div class="stat"><div class="k">Bilans wszystkich gier</div><div class="v ${profit >= 0 ? 'pos' : 'neg'}">${profit >= 0 ? '+' : ''}${fmt(profit)}</div><div class="s">postawione ${fmt(t.bet)} ŻK</div></div>
          <div class="stat"><div class="k">Największa wygrana</div><div class="v">${coin()}${fmt(t.bestWin)}</div><div class="s">na czysto w jednej rundzie</div></div>
          <div class="stat"><div class="k">Najwyższy mnożnik</div><div class="v">×${Number(t.bestX).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}</div><div class="s">${fav ? `ulubiona gra: ${esc(gameName(fav.game))}` : ''}</div></div>
        </div>
        <div class="section"><div class="section-head"><h2>${I.history}Saldo – ostatnie 30 dni</h2></div><div class="card" id="st-chart"></div></div>
        <div class="section"><div class="section-head"><h2>${I.casino}Wyniki w grach</h2></div>
          ${d.games.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Gra</th><th class="num">Rundy</th><th class="num">Wygrane</th><th class="num">Postawione</th><th class="num">Bilans</th><th class="num">Zwrot</th><th class="num">Najlepsza wygrana</th><th class="num">Najwyższy mnożnik</th></tr></thead><tbody>
          ${d.games.map((g) => { const p = g.payout - g.bet; return `<tr><td><b>${esc(gameName(g.game))}</b></td><td class="num">${g.rounds}</td><td class="num">${Math.round((g.wins / g.rounds) * 100)}%</td>
            <td class="num">${amt(g.bet)}</td><td class="num ${p >= 0 ? 'pos' : 'neg'}">${p >= 0 ? '+' : ''}${fmt(p)}</td><td class="num">${g.bet ? Math.round((g.payout / g.bet) * 100) + '%' : '–'}</td>
            <td class="num">${fmt(Math.max(0, g.best_win))}</td><td class="num">${g.best_x !== null ? '×' + Number(g.best_x).toLocaleString('pl-PL') : '–'}</td></tr>`; }).join('')}
          </tbody></table></div>` : '<div class="empty">Jeszcze nie grałeś.</div>'}</div>
        <div class="section"><div class="section-head"><h2>${I.star}Odznaki (${d.achievements})</h2><a class="btn btn-sm" href="#/achievements">Wszystkie osiągnięcia</a></div><div id="st-badges"></div></div>`;
      balanceChart($('#st-chart'), d.balance);
      badges($('#st-badges'));
    } catch (e) { $('#st-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  });

  // ───────── profil gracza (okno i strona) ─────────
  const since = (ms) => {
    const d = Math.floor((Date.now() - ms) / 86400000);
    return d < 1 ? 'od dziś' : d === 1 ? 'od wczoraj' : d < 30 ? `od ${d} dni` : d < 365 ? `od ${Math.floor(d / 30)} mies.` : `od ${Math.floor(d / 365)} lat`;
  };
  function profileHtml(p) {
    const t = p.totals, got = p.achievements.filter((a) => a.unlockedAt);
    const profit = p.won - p.wagered;
    return `<div class="pp">
      <div class="pp-head">
        <div class="pp-ava">${esc(p.username.slice(0, 1).toUpperCase())}</div>
        <div class="pp-who"><div class="pp-name">${esc(p.username)} ${p.isAdmin ? '<span class="badge admin">Admin</span>' : ''}</div>
          <div class="pp-sub"><span class="pp-dot ${p.online ? 'on' : ''}"></span>${p.online ? 'online' : `ostatnio ${ago(p.lastSeen)}`}
            · w kasynie ${since(p.createdAt)} (${new Date(p.createdAt).toLocaleDateString('pl-PL')})</div>
          <div class="pp-sub">${I.crown} VIP: <b>${esc(p.vip.level)}</b>${p.challengeWins ? ` · 🏆 wygrane wyzwania: <b>${p.challengeWins}</b>` : ''}</div></div>
      </div>
      <div class="pp-stats">
        <div><span>Rundy</span><b>${t.rounds}</b></div>
        <div><span>Wygrane rundy</span><b>${t.rounds ? Math.round((t.wins / t.rounds) * 100) + '%' : '–'}</b></div>
        <div><span>Największa wygrana</span><b>${fmt(t.bestWin)} ŻK</b></div>
        <div><span>Najwyższy mnożnik</span><b>×${Number(t.bestX).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}</b></div>
        <div><span>Saldo</span><b>${fmt(p.balance)} ŻK</b></div>
        <div><span>Bilans gier</span><b class="${profit >= 0 ? 'pos' : 'neg'}">${profit >= 0 ? '+' : ''}${fmt(profit)}</b></div>
      </div>
      ${p.biggest ? `<div class="pp-big">💰 Największa wygrana: <b>+${fmt(p.biggest.payout - p.biggest.bet)} ŻK</b> w grze ${esc(gameName(p.biggest.game))}
        (stawka ${fmt(p.biggest.bet)}, ${new Date(p.biggest.at).toLocaleDateString('pl-PL')})</div>` : ''}
      <div class="pp-sec"><h4>Ulubione gry</h4>
        ${p.games.length ? `<div class="pp-games">${p.games.map((g) => `<div><b>${esc(gameName(g.game))}</b><span>${rund(g.rounds)}${g.best_x ? ` · najlepiej ×${Number(g.best_x).toLocaleString('pl-PL')}` : ''}</span></div>`).join('')}</div>`
          : '<div class="dim">Jeszcze nie grał.</div>'}</div>
      <div class="pp-sec"><h4>Odznaki <span class="dim">${got.length} / ${p.achievements.length}</span></h4>
        ${got.length ? `<div class="badge-row">${got.map((a) => `<span class="badge-ico" title="${esc(a.name)} – ${esc(a.desc)}">${a.icon}</span>`).join('')}</div>`
          : '<div class="dim">Jeszcze bez odznak.</div>'}</div>
      ${p.me ? '<div class="pp-sec"><a class="btn btn-sm" href="#/stats">Moje pełne statystyki</a> <a class="btn btn-sm" href="#/achievements">Wszystkie osiągnięcia</a></div>' : ''}
    </div>`;
  }
  async function profileModal(username) {
    try {
      const p = await api('/profile', { username });
      App.openModal({ title: `Profil: ${esc(p.username)}`, icon: I.user, wide: true, body: profileHtml(p) });
    } catch (e) { toast(e.message, 'err'); }
  }
  route('player', async (view) => {
    const u = new URLSearchParams(location.hash.split('?')[1] || '').get('u') || state.user?.username;
    view.innerHTML = `<h1 class="page-title">${I.user}Profil gracza</h1><div class="card" id="pl-body"><div class="empty">Ładowanie…</div></div>`;
    if (!u) { $('#pl-body').innerHTML = '<div class="empty">Podaj gracza.</div>'; return; }
    try { $('#pl-body').innerHTML = profileHtml(await api('/profile', { username: u })); } catch (e) { $('#pl-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  });
  // klik w nick (czat, ranking, wyzwania) otwiera profil
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-user]');
    if (!el) return;
    e.preventDefault();
    profileModal(el.dataset.user);
  });

  void onLeave;
  return { openBell, setUnread, chat, badges, profileModal };
})();
