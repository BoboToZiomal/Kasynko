/* Diabełskie Kasyno – powiadomienia, czat przy stołach, wyzwania tygodniowe, statystyki i osiągnięcia. */
'use strict';

const Social = (() => {
  const { I, api, toast, coin, fmt, amt, esc, nk, dateTime, ago, $, $$, route, onLeave, state, requireLogin, gameName, authModal, setUser, ava, avPut } = App;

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
          <button type="button" class="chat-u${m.admin ? ' admin' : ''}" data-user="${esc(m.username)}" title="Profil gracza">${ava(m.username, m.av, 'ava-xs')}${nk(m.username)}</button><span class="chat-t">${esc(m.body)}</span>
          <span class="chat-at">${new Date(m.at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</span>
          ${state.user?.isAdmin ? `<button class="chat-del" data-del="${m.id}" title="Usuń wiadomość">×</button>` : ''}</div>`).join('')
        : '<div class="empty">Brak wiadomości – napisz pierwszy!</div>';
      if (atBottom || add.some((m) => m.mine)) list.scrollTop = list.scrollHeight;
      $('#chat-n', container).textContent = msgs.length ? ` · ${msgs.length}` : '';
    };
    const take = (arr) => { const fresh = arr.filter((m) => m.id > last); if (fresh.length) { last = fresh[fresh.length - 1].id; draw(fresh); if (msgs.length && fresh.some((m) => !m.mine)) Sound.play('click'); } };
    async function load() {
      if (!alive || document.hidden) return;
      try {
        const d = await api('/chat/list', { room, after: last });
        if (d.locked) {
          list.innerHTML = `<div class="empty">${state.user ? 'Czat będzie widoczny po akceptacji konta.' : 'Zaloguj się, aby czytać czat.'}</div>`;
          return;
        }
        take(d.messages);
      } catch { /* ignoruj */ }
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
  const MEDAL = ['🥇', '🥈', '🥉'];
  const zk = (v) => Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
  // remis: sąsiad z tym samym miejscem
  const tie = (list, t, i) => (list[i - 1] && list[i - 1].place === t.place) || (list[i + 1] && list[i + 1].place === t.place);
  function left(ms) {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    return d ? `${d} d ${h} godz.` : `${h} godz. ${m % 60} min`;
  }
  route('challenges', async (view) => {
    view.innerHTML = `<h1 class="page-title">${I.trophy}Wyzwania tygodniowe</h1><div id="ch-body"><div class="empty">Ładowanie…</div></div>`;
    try {
      const d = await api('/challenges');
      const wall = d.locked ? App.loginWall('Ranking wyzwań') : '';
      $('#ch-body').innerHTML = `${wall}
        <div class="card ch-top"><div><b>Tydzień ${new Date(d.weekStart).toLocaleDateString('pl-PL')} – ${new Date(d.weekEnd - 1).toLocaleDateString('pl-PL')}</b>
          <div class="muted">Koniec za ${left(d.weekEnd - Date.now())}. Po zakończeniu tygodnia nagrody trafiają automatycznie do 3 najlepszych graczy w każdej kategorii. Remis = to samo miejsce i ta sama nagroda (ex aequo).</div></div></div>
        <div class="ch-grid">${d.kinds.map((k) => `<div class="card ch-card">
          <div class="ch-h"><h3>${esc(k.name)}</h3></div>
          <p class="dim ch-desc">${esc(k.desc)}</p>
          <div class="ch-prizes">${k.prizes.map((p, i) => `<span class="${Number(p) > 0 ? '' : 'none'}">${MEDAL[i]} ${Number(p) > 0 ? `${zk(p)} ŻK` : '–'}</span>`).join('')}</div>
          ${k.top.length ? `<ol class="ch-list">${k.top.map((t, i) => `<li class="${t.mine ? 'mine' : ''}${t.place <= 3 ? ' prize' : ''}"><span class="ch-rank" title="${t.place}. miejsce${tie(k.top, t, i) ? ' ex aequo' : ''}">${MEDAL[t.place - 1] || t.place}</span>
            <button type="button" class="ch-name plink" data-user="${esc(t.username)}">${ava(t.username, t.av, 'ava-xs')}${nk(t.username)}</button><b>${fmtVal(k.kind, t.value)}</b>${tie(k.top, t, i) ? '<small class="ch-tie">ex aequo</small>' : ''}</li>`).join('')}</ol>` : '<div class="empty">Jeszcze nikt nie zagrał w tym tygodniu.</div>'}
          ${k.me && k.me.rank > 10 ? `<div class="ch-me">Twoje miejsce: <b>${k.me.rank}.</b> · ${fmtVal(k.kind, k.me.value)}</div>` : ''}
        </div>`).join('')}</div>
        ${d.last.length ? `<div class="section"><div class="section-head"><h2>${I.crown}Nagrodzeni w poprzednim tygodniu</h2></div>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Wyzwanie</th><th>Miejsce</th><th>Gracz</th><th class="num">Wynik</th><th class="num">Nagroda</th></tr></thead><tbody>
          ${d.last.map((l) => `<tr><td>${esc(l.name)}</td><td>${MEDAL[l.place - 1] || ''} ${l.place}.</td><td><button type="button" class="plink" data-user="${esc(l.username)}">${ava(l.username, l.av, 'ava-xs')}${nk(l.username)}</button></td><td class="num">${fmtVal(l.kind, l.value)}</td><td class="num">${l.amount ? amt(l.amount) : '–'}</td></tr>`).join('')}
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
      const pu = d.user || {};
      $('#st-body').innerHTML = `
        ${pu.prestige ? `<p class="muted" style="margin:-6px 0 14px">${I.crown} Prestiż ${pu.prestige} – statystyki liczone od ${dateTime(pu.statsFrom || pu.prestigeAt)}.</p>`
          : pu.statsFrom ? `<p class="muted" style="margin:-6px 0 14px">Statystyki zresetowane – liczone od ${dateTime(pu.statsFrom)}.</p>` : ''}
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
        ${ava(p.username, p.av, 'ava-xl')}
        <div class="pp-who"><div class="pp-name">${nk(p.username)} ${p.isAdmin ? '<span class="badge admin">Admin</span>' : ''}</div>
          <div class="pp-sub"><span class="pp-dot ${p.online ? 'on' : ''}"></span>${p.online ? 'online' : `ostatnio ${ago(p.lastSeen)}`}
            · w kasynie ${since(p.createdAt)} (${new Date(p.createdAt).toLocaleDateString('pl-PL')})</div>
          <div class="pp-sub">${I.crown} VIP: <b>${esc(p.vip.level)}</b>${p.prestige ? ` · prestiż: <b>${p.prestige}</b>${p.prestigeAt ? ` <span class="dim">(statystyki od ${new Date(p.prestigeAt).toLocaleDateString('pl-PL')})</span>` : ''}` : ''}${p.challengeWins ? ` · 🏆 wygrane wyzwania: <b>${p.challengeWins}</b>` : ''}</div></div>
      </div>
      <div class="pp-stats">
        <div><span>Rundy</span><b>${t.rounds}</b></div>
        <div><span>Wygrane rundy</span><b>${t.rounds ? Math.round((t.wins / t.rounds) * 100) + '%' : '–'}</b></div>
        <div><span>Największa wygrana</span><b>${fmt(t.bestWin)} ŻK</b></div>
        <div><span>Najwyższy mnożnik</span><b>${t.rounds ? '×' + Number(t.bestX).toLocaleString('pl-PL', { maximumFractionDigits: 2 }) : '–'}</b></div>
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
    const wall = App.loginWall('Profil gracza');
    if (wall) { $('#pl-body').outerHTML = wall; return; }
    try { $('#pl-body').innerHTML = profileHtml(await api('/profile', { username: u })); } catch (e) { $('#pl-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  });
  // klik w nick (czat, ranking, wyzwania) otwiera profil
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-user]');
    if (!el) return;
    e.preventDefault();
    profileModal(el.dataset.user);
  });

  // ───────── avatar: wybór zdjęcia i kadrowanie ─────────
  function avatarModal(onDone) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = () => {
      const f = inp.files?.[0];
      if (!f) return;
      if (f.size > 20e6) { toast('Plik jest za duży (maks. 20 MB)', 'err'); return; }
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => cropModal(img, url, onDone);
      img.onerror = () => { URL.revokeObjectURL(url); toast('Nie udało się wczytać obrazka – wybierz JPG, PNG, WEBP lub GIF', 'err'); };
      img.src = url;
    };
    inp.click();
  }
  function cropModal(img, url, onDone) {
    const S = 260, OUT = 128;
    const iw = img.naturalWidth, ih = img.naturalHeight, base = Math.max(S / iw, S / ih);
    let zoom = 1, ox = 0, oy = 0;
    const clamp = () => {
      const sc = base * zoom, mx = Math.max(0, (iw * sc - S) / 2), my = Math.max(0, (ih * sc - S) / 2);
      ox = Math.min(mx, Math.max(-mx, ox)); oy = Math.min(my, Math.max(-my, oy));
    };
    const paint = (ctx, size) => {
      const k = size / S, sc = base * zoom * k, w = iw * sc, h = ih * sc;
      ctx.fillStyle = '#1a2c38'; ctx.fillRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, size / 2 - w / 2 + ox * k, size / 2 - h / 2 + oy * k, w, h);
    };
    App.openModal({
      title: 'Twój avatar', icon: I.camera,
      body: `<div class="av-crop" id="av-crop"><canvas width="${S * 2}" height="${S * 2}"></canvas></div>
        <div class="av-row"><span>−</span><input type="range" id="av-zoom" min="1" max="4" step="0.01" value="1" aria-label="Przybliżenie"><span>+</span></div>
        <p class="dim av-hint">Przeciągnij zdjęcie, żeby je ustawić w kółku. Suwakiem (albo kółkiem myszy) przybliżysz.</p>
        <div class="av-prev"><canvas id="av-p1" width="128" height="128"></canvas><canvas id="av-p2" width="64" height="64"></canvas><canvas id="av-p3" width="40" height="40"></canvas><span>Tak będzie widać Twój avatar na czacie i w profilu</span></div>
        <div class="form-error hidden"></div>
        <button class="btn btn-green btn-block btn-lg" id="av-save">Zapisz avatar</button>`,
      onMount(modal, close) {
        const box = $('#av-crop', modal), cv = $('canvas', box), ctx = cv.getContext('2d'), zr = $('#av-zoom', modal);
        const prev = [$('#av-p1', modal), $('#av-p2', modal), $('#av-p3', modal)];
        let raf = 0;
        const redraw = () => {
          if (raf) return;
          raf = requestAnimationFrame(() => {
            raf = 0; clamp(); paint(ctx, S * 2);
            for (const p of prev) { const c = p.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(cv, 0, 0, p.width, p.height); }
          });
        };
        const setZoom = (z) => { zoom = Math.min(4, Math.max(1, z)); zr.value = zoom; redraw(); };
        zr.oninput = () => setZoom(Number(zr.value));
        box.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
        const pts = new Map();
        let pinch = 0;
        box.addEventListener('pointerdown', (e) => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); box.classList.add('drag'); });
        box.addEventListener('pointermove', (e) => {
          const p = pts.get(e.pointerId);
          if (!p) return;
          const r = S / box.getBoundingClientRect().width;
          if (pts.size === 1) { ox += (e.clientX - p.x) * r; oy += (e.clientY - p.y) * r; }
          p.x = e.clientX; p.y = e.clientY;
          if (pts.size === 2) {
            const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch) setZoom(zoom * (d / pinch));
            pinch = d;
          }
          redraw();
        });
        const up = (e) => { pts.delete(e.pointerId); pinch = 0; if (!pts.size) box.classList.remove('drag'); };
        box.addEventListener('pointerup', up);
        box.addEventListener('pointercancel', up);
        redraw();
        $('#av-save', modal).onclick = async () => {
          const btn = $('#av-save', modal), err = $('.form-error', modal);
          clamp();
          // najpierw większy kadr, potem zmniejszenie – ostrzejszy wynik przy dużych zdjęciach
          const mid = document.createElement('canvas'); mid.width = mid.height = OUT * 4; paint(mid.getContext('2d'), OUT * 4);
          const out = document.createElement('canvas'); out.width = out.height = OUT;
          const oc = out.getContext('2d'); oc.imageSmoothingQuality = 'high'; oc.drawImage(mid, 0, 0, OUT, OUT);
          let data = out.toDataURL('image/webp', 0.85);
          if (!data.startsWith('data:image/webp')) data = out.toDataURL('image/jpeg', 0.88);
          btn.disabled = true;
          try {
            const r = await api('/avatar', { data });
            avPut(r.user.username, r.user.av, data);
            setUser(r.user);
            URL.revokeObjectURL(url);
            toast('Avatar zapisany', 'ok');
            close();
            onDone?.();
          } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); btn.disabled = false; }
        };
      },
    });
  }

  void onLeave;
  return { openBell, setUnread, chat, badges, profileModal, avatarModal };
})();
