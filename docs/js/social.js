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
        if (fresh?.kind === 'achievement') achCheck();
        else if (fresh) { toast(fresh.title, 'ok'); Sound.play('bonus'); }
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
    const input = $('#chat-in', container), send = $('#chat-form button', container);
    function syncChat() {
      const waiting = state.user?.approved === false;
      input.disabled = send.disabled = waiting;
      input.placeholder = waiting ? 'Czat po akceptacji konta' : state.user ? 'Napisz coś…' : 'Zaloguj się, aby pisać';
    }
    syncChat();
    document.addEventListener('dk:user', syncChat);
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
    return () => { alive = false; clearInterval(timer); document.removeEventListener('dk:user', syncChat); };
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
          <div class="muted">Koniec za ${left(d.weekEnd - Date.now()).replace(/\.$/, '')}. Po zakończeniu tygodnia nagrody trafiają automatycznie do 3 najlepszych graczy w każdej kategorii. Remis = to samo miejsce i ta sama nagroda (ex aequo).</div></div></div>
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
  const RAR = { c: 'Zwykłe', r: 'Rzadkie', e: 'Epickie', l: 'Legendarne' };
  const RORD = { l: 0, e: 1, r: 2, c: 3 };
  const CATS = { start: 'Start', wygrane: 'Wygrane', gry: 'Gry', inne: 'Inne' };
  const nf = (n) => Number(n).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
  const zkc = (c) => `${nf(c / 100)} ŻK`;
  const featName = (d) => d.achievements.find((a) => a.code === d.summary.badge);
  /** Kafelek osiągnięcia (me = własne – z przyciskami odbioru i wyróżnienia). */
  function achCard(a, me, badge) {
    const got = !!a.unlockedAt, pr = a.progress, feat = got && a.code === badge;
    const prog = pr && pr[1] ? `<div class="ach-prog"><i style="width:${Math.min(100, (pr[0] / pr[1]) * 100).toFixed(1)}%"></i></div>
      <small class="ach-pn">${nf(Math.min(pr[0], pr[1]))} / ${nf(pr[1])}</small>` : '';
    const act = !me ? '' : got
      ? `<div class="ach-act">${a.claimed ? `<span class="ach-paid">✓ odebrano ${zkc(a.reward)}</span>` : `<button type="button" class="btn btn-sm btn-green ach-claim" data-claim="${a.code}">🎁 Odbierz ${zkc(a.reward)}</button>`}
          <button type="button" class="btn btn-sm ach-feat${feat ? ' on' : ''}" data-feat="${feat ? '' : a.code}" title="${feat ? 'Usuń odznakę spod nicka' : 'Pokazuj tę odznakę przy swoim nicku'}">${feat ? '★ Przy nicku' : '☆ Wyróżnij'}</button></div>`
      : `<div class="ach-act"><span class="ach-rew">🎁 ${zkc(a.reward)}</span></div>`;
    return `<div class="ach r-${a.r}${got ? ' got' : ''}${got && me && !a.claimed ? ' claim' : ''}${feat ? ' feat' : ''}" data-code="${a.code}">
      <div class="ach-icon">${a.icon}</div>
      <div class="ach-txt"><div class="ach-top"><b>${esc(a.name)}</b><span class="ach-rar">${RAR[a.r] || ''}</span></div>
        <span>${esc(a.desc)}</span>${prog}
        <small>${got ? `zdobyte ${dateTime(a.unlockedAt)}` : 'do zdobycia'}${a.pct > 0 ? ` · ma ${a.pct}% graczy` : ''} · ${a.points} pkt</small>${act}</div></div>`;
  }
  function achHero(d) {
    const sm = d.summary, list = d.achievements, got = list.filter((a) => a.unlockedAt);
    const nx = sm.next, from = sm.titleFrom || 0;
    const pct = nx ? ((sm.points - from) / (nx.from - from)) * 100 : 100;
    const fa = featName(d);
    const rc = Object.keys(RAR).map((r) => { const all = list.filter((a) => a.r === r); return `<span class="ah-r r-${r}"><i></i>${RAR[r]} <b>${all.filter((a) => a.unlockedAt).length}/${all.length}</b></span>`; }).join('');
    return `<div class="card ach-hero">
      <div class="ah-main">
        <div class="ah-badge${fa ? ` r-${fa.r}` : ''}">${fa ? fa.icon : '🏅'}</div>
        <div class="ah-who"><small>${d.me ? 'Twój tytuł' : `Tytuł gracza ${esc(d.username)}`}</small><h2>${esc(sm.title)}</h2>
          <div class="ah-sub"><b>${sm.points}</b> / ${sm.maxPoints} pkt · <b>${got.length}</b> / ${list.length} odznak</div></div>
        ${d.me ? `<div class="ah-claim">${sm.toClaim ? `<div class="ah-gift">🎁 Do odebrania <b>${zkc(sm.toClaim)}</b></div><button type="button" class="btn btn-green" id="ac-claim-all">Odbierz wszystkie</button>`
          : '<div class="dim">Wszystkie nagrody odebrane ✓</div>'}</div>` : ''}
      </div>
      <div class="ah-next"><div class="ah-nl">${nx ? `Następny tytuł: <b>${esc(nx.name)}</b> <span class="dim">· brakuje ${nx.from - sm.points} pkt</span>` : '<b>Najwyższy tytuł zdobyty!</b>'}</div>
        <div class="ah-bar"><i style="width:${Math.max(2, Math.min(100, pct)).toFixed(1)}%"></i></div></div>
      <div class="ah-rars">${rc}</div>
    </div>`;
  }
  /** Lecące monety z przycisku do salda. */
  function coinBurst(from) {
    const w = document.querySelector('.wallet .bal') || document.querySelector('.wallet');
    if (!from || !w || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = from.getBoundingClientRect(), b = w.getBoundingClientRect();
    for (let i = 0; i < 10; i++) {
      const c = document.createElement('i');
      c.className = 'fly-coin';
      document.body.appendChild(c);
      const x0 = a.left + a.width / 2 + (Math.random() - 0.5) * 40, y0 = a.top + a.height / 2;
      const x1 = b.left + 26, y1 = b.top + b.height / 2, mx = (x0 + x1) / 2 + (Math.random() - 0.5) * 160, my = Math.min(y0, y1) - 60 - Math.random() * 80;
      c.animate([
        { transform: `translate(${x0}px,${y0}px) scale(.6)`, opacity: 0 },
        { transform: `translate(${mx}px,${my}px) scale(1.1)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${x1}px,${y1}px) scale(.5)`, opacity: 0.9 },
      ], { duration: 750 + i * 45, delay: i * 40, easing: 'cubic-bezier(.4,0,.6,1)' }).onfinish = () => c.remove();
    }
  }
  /** Konfetti (bez bibliotek) – krótka eksplozja z punktu. */
  function confetti(x, y, n = 70, colors = ['#f6c544', '#ff5a6e', '#00e701', '#5ab0ff', '#c86bff', '#fff']) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (typeof FX !== 'undefined') { if (!FX.enabled()) return; if (FX.reduced()) n = Math.round(n * 0.35); }   // ustawienie „Efekty” z profilu
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.className = 'confetti';
      c.style.background = colors[i % colors.length];
      if (i % 3 === 0) c.style.borderRadius = '50%';
      document.body.appendChild(c);
      const ang = Math.random() * Math.PI * 2, sp = 120 + Math.random() * 260;
      const dx = Math.cos(ang) * sp, dy = Math.sin(ang) * sp - 140;
      c.animate([
        { transform: `translate(${x}px,${y}px) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${x + dx}px,${y + dy}px) rotate(${360 + Math.random() * 360}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x + dx * 1.25}px,${y + dy + 320}px) rotate(${720 + Math.random() * 360}deg)`, opacity: 0 },
      ], { duration: 1400 + Math.random() * 900, easing: 'cubic-bezier(.15,.7,.4,1)' }).onfinish = () => c.remove();
    }
  }
  async function claim(code, btn) {
    try {
      const br = btn?.getBoundingClientRect?.();
      const r = await api('/achievements/claim', code ? { code } : {});
      // żetony z przycisku do salda: wspólny silnik efektów, a gdy efekty wyłączone – nic (stare monetki tylko bez silnika)
      if (typeof FX !== 'undefined') { if (br?.width) FX.toBalance({ from: { x: br.left + br.width / 2, y: br.top + br.height / 2 }, amount: r.amount, n: 8 }); }
      else coinBurst(btn);
      Sound.play('coins');
      setTimeout(() => setUser(r.user), 700);
      toast(`Odebrano ${zkc(r.amount)} za ${r.claimed === 1 ? 'osiągnięcie' : `osiągnięcia (${r.claimed})`}`, 'ok');
      return r;
    } catch (e) { toast(e.message, 'err'); return null; }
  }
  async function feature(code) {
    try {
      const r = await api('/achievements/feature', { code: code || null });
      App.nbSet(state.user.username, r.icon, code ? achCache?.find((a) => a.code === code)?.name : '');
      toast(code ? 'Odznaka będzie widoczna przy Twoim nicku' : 'Usunięto odznakę spod nicka', 'ok');
      return true;
    } catch (e) { toast(e.message, 'err'); return false; }
  }
  let achCache = null;
  route('achievements', async (view) => {
    if (!state.user) { view.innerHTML = `<h1 class="page-title">${I.star}Osiągnięcia</h1><div class="card"><p class="muted">Zaloguj się, aby zbierać odznaki.</p><button class="btn btn-green" id="ac-login">Zaloguj się</button></div>`; $('#ac-login').onclick = () => authModal('login'); return; }
    view.innerHTML = `<h1 class="page-title">${I.star}Osiągnięcia</h1><div id="ac-body"><div class="empty">Ładowanie…</div></div>`;
    let d, filt = 'all', cat = 'all';
    try { const p = sessionStorage.getItem('dk-ach-f'); if (p) [filt, cat] = p.split('|'); } catch { /* bez pamięci */ }
    const grid = () => {
      const list = d.achievements.filter((a) => (cat === 'all' || a.cat === cat)
        && (filt === 'all' || (filt === 'got' ? a.unlockedAt : filt === 'todo' ? !a.unlockedAt : a.unlockedAt && !a.claimed)));
      // do zdobycia: najbliższe ukończenia na górze
      if (filt === 'todo') list.sort((x, y) => ((y.progress ? y.progress[0] / y.progress[1] : 0) - (x.progress ? x.progress[0] / x.progress[1] : 0)) || RORD[y.r] - RORD[x.r]);
      $('#ac-grid').innerHTML = list.length ? list.map((a) => achCard(a, true, d.summary.badge)).join('') : '<div class="empty">Nic tu nie ma.</div>';
    };
    const draw = () => {
      achCache = d.achievements;
      const n = (f) => d.achievements.filter((a) => (f === 'got' ? a.unlockedAt : f === 'todo' ? !a.unlockedAt : a.unlockedAt && !a.claimed)).length;
      $('#ac-body').innerHTML = `${achHero(d)}
        <div class="ach-filters">
          <div class="tabs" id="ac-f">${[['all', 'Wszystkie', d.achievements.length], ['got', 'Zdobyte', n('got')], ['todo', 'Do zdobycia', n('todo')], ['claim', 'Do odebrania', n('claim')]]
            .map(([k, t, c]) => `<button type="button" data-f="${k}" class="${filt === k ? 'active' : ''}">${t} <span class="tab-n">${c}</span></button>`).join('')}</div>
          <div class="ach-cats" id="ac-c">${[['all', 'Wszystkie'], ...Object.entries(CATS)].map(([k, t]) => `<button type="button" data-c="${k}" class="${cat === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        </div>
        <div class="ach-grid" id="ac-grid"></div>`;
      grid();
    };
    const reload = async () => { d = await api('/achievements', {}); draw(); };
    try { await reload(); } catch (e) { $('#ac-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    $('#ac-body').addEventListener('click', async (e) => {
      const f = e.target.closest('[data-f]'), c = e.target.closest('[data-c]');
      if (f || c) {
        if (f) filt = f.dataset.f; else cat = c.dataset.c;
        try { sessionStorage.setItem('dk-ach-f', `${filt}|${cat}`); } catch { /* bez pamięci */ }
        $$('#ac-f button').forEach((b) => b.classList.toggle('active', b.dataset.f === filt));
        $$('#ac-c button').forEach((b) => b.classList.toggle('on', b.dataset.c === cat));
        grid(); return;
      }
      const cl = e.target.closest('[data-claim]'), all = e.target.closest('#ac-claim-all'), ft = e.target.closest('[data-feat]');
      if (cl || all) {
        const btn = cl || all;
        btn.disabled = true;
        const card = cl?.closest('.ach');
        if (await claim(cl?.dataset.claim, btn)) { card?.classList.add('just-claimed'); setTimeout(() => reload().catch(() => {}), 650); } else btn.disabled = false;
      } else if (ft) {
        ft.disabled = true;
        if (await feature(ft.dataset.feat)) await reload().catch(() => {}); else ft.disabled = false;
      }
    });
  });

  // ───────── okienko „osiągnięcie odblokowane” ─────────
  // Pokazujemy osiągnięcia zdobyte po ostatnio widzianym (pamięć w przeglądarce) – bez powtórek i bez starych.
  const seenKey = () => `dk-ach-seen-${state.user?.id}`;
  let popQ = [], popBusy = false, checkT = 0;
  function achUnlocked() { clearTimeout(checkT); checkT = setTimeout(achCheck, 2200); }   // po chwili – żeby nie zdradzić wyniku przed końcem animacji gry
  async function achCheck() {
    if (!state.user) return;
    try {
      const d = await api('/achievements', {});
      achCache = d.achievements;
      let seen = null;
      try { seen = Number(localStorage.getItem(seenKey())) || null; } catch { /* bez pamięci */ }
      const max = Math.max(0, ...d.achievements.map((a) => a.unlockedAt || 0));
      try { localStorage.setItem(seenKey(), String(Math.max(max, seen || 0))); } catch { /* bez pamięci */ }
      if (seen === null) return;                      // pierwsze uruchomienie – stare odznaki nie wyskakują
      const fresh = d.achievements.filter((a) => a.unlockedAt > seen && !a.claimed).sort((x, y) => x.unlockedAt - y.unlockedAt);
      popQ.push(...fresh.filter((a) => !popQ.some((q) => q.code === a.code)));
      nextPop();
    } catch { /* ignoruj */ }
  }
  function nextPop() {
    if (popBusy || !popQ.length) return;
    popBusy = true;
    const a = popQ.shift();
    const el = document.createElement('div');
    el.className = `ach-pop r-${a.r}`;
    el.innerHTML = `<div class="ap-rays"></div><button type="button" class="ap-x" aria-label="Zamknij">${I.close}</button>
      <div class="ap-k">Osiągnięcie odblokowane!</div>
      <div class="ap-ico">${a.icon}</div>
      <div class="ap-name">${esc(a.name)}</div>
      <div class="ap-desc">${esc(a.desc)}</div>
      <div class="ap-meta"><span class="ach-rar">${RAR[a.r]}</span> +${a.points} pkt</div>
      <div class="ap-btns"><button type="button" class="btn btn-green" data-ap="claim">🎁 Odbierz ${zkc(a.reward)}</button><a class="btn" href="#/achievements" data-ap="go">Zobacz</a></div>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));
    Sound.play('achieve', a.r === 'e' || a.r === 'l');
    const r = el.getBoundingClientRect();
    setTimeout(() => confetti(r.left + r.width / 2, r.top + 70, a.r === 'l' ? 140 : a.r === 'e' ? 100 : 60), 250);
    let t = setTimeout(done, 9000);
    el.addEventListener('pointerenter', () => clearTimeout(t));
    el.addEventListener('pointerleave', () => { clearTimeout(t); t = setTimeout(done, 4000); });
    function done() {
      clearTimeout(t);
      if (!el.isConnected) return;
      el.classList.remove('in'); el.classList.add('out');
      setTimeout(() => { el.remove(); popBusy = false; nextPop(); }, 380);
    }
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-ap], .ap-x');
      if (!b) return;
      if (b.dataset.ap === 'claim') { b.disabled = true; if (await claim(a.code, b)) { b.textContent = '✓ Odebrano'; setTimeout(done, 900); } else b.disabled = false; }
      else done();
    });
  }
  setTimeout(achCheck, 4000);   // ustawia punkt startowy (i pokazuje zdobyte, gdy strona była zamknięta po ostatniej wizycie)

  /** Karta na stronie głównej: tytuł, punkty, nagrody do odebrania i 3 najbliższe osiągnięcia. */
  async function homeAch(el) {
    if (!el || !state.user) return;
    try {
      const d = await api('/achievements', {});
      if (!el.isConnected) return;
      const sm = d.summary, fa = featName(d), got = d.achievements.filter((a) => a.unlockedAt).length;
      const todo = d.achievements.filter((a) => !a.unlockedAt);
      const ratio = (a) => (a.progress && a.progress[1] ? a.progress[0] / a.progress[1] : -1);
      const near = todo.filter((a) => ratio(a) > 0).sort((x, y) => ratio(y) - ratio(x)).slice(0, 3);
      for (const a of todo) { if (near.length >= 3) break; if (!near.includes(a)) near.push(a); }
      el.innerHTML = `<div class="section-head"><h2>${I.star}<a href="#/achievements">Osiągnięcia</a></h2><a class="btn btn-sm" href="#/achievements">Wszystkie</a></div>
        <div class="card home-ach">
          <a class="ha-sum" href="#/achievements"><div class="ah-badge ha-badge${fa ? ` r-${fa.r}` : ''}">${fa ? fa.icon : '🏅'}</div>
            <div class="ha-who"><small>Twój tytuł</small><b>${esc(sm.title)}</b><span>${sm.points} pkt · ${got} / ${d.achievements.length} odznak</span></div></a>
          ${sm.toClaim ? `<a class="btn btn-green ha-claim" href="#/achievements">🎁 Odbierz ${zkc(sm.toClaim)}</a>` : ''}
          <div class="ha-list">${near.map((a) => `<a class="ha-item r-${a.r}" href="#/achievements" title="${esc(a.desc)}">
            <span class="ha-ico">${a.icon}</span><span class="ha-txt"><b>${esc(a.name)}</b>
            ${a.progress && a.progress[1] ? `<span class="ach-prog"><i style="width:${Math.min(100, ratio(a) * 100).toFixed(1)}%"></i></span><small>${nf(Math.min(a.progress[0], a.progress[1]))} / ${nf(a.progress[1])}</small>`
              : `<small>${esc(a.desc)}</small>`}</span><span class="ach-rar">${RAR[a.r]}</span></a>`).join('')}</div>
        </div>`;
    } catch { el.innerHTML = ''; }
  }

  /** Odznaki w profilu / statystykach – kolorowe wg rzadkości, wyróżniona pierwsza. */
  function badgeRow(list, badge) {
    const got = list.filter((a) => a.unlockedAt).sort((x, y) => (y.code === badge) - (x.code === badge) || RORD[x.r] - RORD[y.r]);
    return got.length ? `<div class="badge-row">${got.map((a) => `<span class="badge-ico r-${a.r}${a.code === badge ? ' feat' : ''}" title="${esc(a.name)} (${RAR[a.r]}) – ${esc(a.desc)}">${a.icon}</span>`).join('')}</div>` : '';
  }
  async function badges(el, user) {
    try {
      const d = await api('/achievements', user ? { user } : {});
      el.innerHTML = badgeRow(d.achievements, d.summary.badge)
        ? `<div class="badge-title">🏅 <b>${esc(d.summary.title)}</b> <span class="dim">· ${d.summary.points} pkt</span></div>${badgeRow(d.achievements, d.summary.badge)}`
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
          ${p.achSummary ? `<div class="pp-title">🏅 ${esc(p.achSummary.title)}</div>` : ''}
          <div class="pp-sub">${I.crown} VIP: <b>${esc(p.vip.level)}</b>${p.prestige ? ` · prestiż: <b>${p.prestige}</b>${p.prestigeAt ? ` <span class="dim">(statystyki od ${new Date(p.prestigeAt).toLocaleDateString('pl-PL')})</span>` : ''}` : ''}${p.challengeWins ? ` · 🏆 wygrane wyzwania: <b>${p.challengeWins}</b>` : ''}</div></div>
      </div>
      <div class="pp-stats">
        <div><span>Rundy</span><b>${t.rounds}</b></div>
        <div><span>Wygrane rundy</span><b>${t.rounds ? Math.round((t.wins / t.rounds) * 100) + '%' : '–'}</b></div>
        <div><span>Największa wygrana</span><b>${fmt(t.bestWin)} ŻK</b></div>
        <div><span>Najwyższy mnożnik</span><b>${t.rounds ? '×' + Number(t.bestX).toLocaleString('pl-PL', { maximumFractionDigits: 2 }) : '–'}</b></div>
        <div><span>Saldo</span><b>${fmt(p.balance)} ŻK</b></div>
        <div><span>Bilans gier</span><b class="${profit > 0 ? 'pos' : profit < 0 ? 'neg' : ''}">${profit > 0 ? '+' : ''}${fmt(profit)}</b></div>
      </div>
      ${p.biggest ? `<div class="pp-big">💰 Największa wygrana: <b>+${fmt(p.biggest.payout - p.biggest.bet)} ŻK</b> w grze ${esc(gameName(p.biggest.game))}
        (stawka ${fmt(p.biggest.bet)}, ${new Date(p.biggest.at).toLocaleDateString('pl-PL')})</div>` : ''}
      <div class="pp-sec"><h4>Ulubione gry</h4>
        ${p.games.length ? `<div class="pp-games">${p.games.map((g) => `<div><b>${esc(gameName(g.game))}</b><span>${rund(g.rounds)}${g.best_x ? ` · najlepiej ×${Number(g.best_x).toLocaleString('pl-PL')}` : ''}</span></div>`).join('')}</div>`
          : '<div class="dim">Jeszcze nie grał.</div>'}</div>
      <div class="pp-sec"><h4>Odznaki <span class="dim">${got.length} / ${p.achievements.length}${p.achSummary ? ` · ${p.achSummary.points} pkt` : ''}</span></h4>
        ${badgeRow(p.achievements, p.achSummary?.badge) || '<div class="dim">Jeszcze bez odznak.</div>'}</div>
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
  return { openBell, setUnread, chat, badges, profileModal, avatarModal, achUnlocked, confetti, homeAch };
})();
