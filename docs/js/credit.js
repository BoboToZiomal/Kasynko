/* Diabełskie Kasyno – zakładka Kredyt: zdolność kredytowa, wniosek, przyjęcie oferty i spłata. */
'use strict';

const Credit = (() => {
  const { I, api, toast, coin, fmt, amt, pln, esc, dateTime, $, $$, route, onLeave, state, setUser, authModal } = App;

  const STATUS = {
    pending: ['Czeka na decyzję', 'pending'], offered: ['Oferta do przyjęcia', 'online'], active: ['Aktywny', 'online'],
    repaid: ['Spłacony', 'online'], rejected: ['Odrzucony', 'blocked'], declined: ['Oferta odrzucona', ''],
    cancelled: ['Wycofany', ''], forgiven: ['Umorzony', 'pending'],
  };
  const statusBadge = (s) => `<span class="badge ${STATUS[s]?.[1] ?? ''}">${STATUS[s]?.[0] ?? esc(s)}</span>`;
  const pct = (n) => `${Number(n).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`;
  const interest = (amount, rate) => Math.ceil((amount * rate) / 100);
  const pts = (n) => `<span class="${n > 0 ? 'pos' : n < 0 ? 'neg' : 'dim'}">${n > 0 ? '+' : ''}${n} pkt</span>`;

  /** Ile zostało do terminu, np. „2 dni 4 godz.” albo „1 godz. 12 min”. */
  function left(ms) {
    const m = Math.max(0, Math.floor(ms / 60000));
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    if (d) return `${d} ${d === 1 ? 'dzień' : 'dni'} ${h} godz.`;
    if (h) return `${h} godz. ${mm} min`;
    return `${mm} min`;
  }

  function levelsTable(c) {
    return `<div class="table-wrap"><table class="tbl"><thead><tr><th>Poziom</th><th class="num">Od punktów</th><th class="num">Limit kredytu</th><th class="num">Oprocentowanie</th><th></th></tr></thead><tbody>
      ${c.levels.filter((l) => l.from > -1000000).map((l) => `<tr><td><b>${esc(l.name)}</b></td><td class="num">${l.from}</td>
        <td class="num">${l.limit ? amt(l.limit * 100) : '–'}</td><td class="num">${l.limit ? pct(l.rate) : '–'}</td>
        <td>${l.name === c.level.name ? '<span class="badge online">Twój poziom</span>' : ''}</td></tr>`).join('')}
      <tr><td><b>Czarna lista</b></td><td class="num">poniżej −299</td><td class="num">brak kredytu</td><td class="num">–</td>
        <td>${c.level.name === 'Czarna lista' ? '<span class="badge blocked">Twój poziom</span>' : ''}</td></tr>
      </tbody></table></div>`;
  }

  function scoreCard(c) {
    const from = c.level.from > -1000000 ? c.level.from : -600;
    const to = c.next ? c.next.from : from;
    const p = c.next ? Math.max(0, Math.min(100, ((c.score - from) / (to - from)) * 100)) : 100;
    return `<div class="card credit-score">
      <div class="cs-head"><span class="muted">Twoja zdolność kredytowa</span><span class="cs-pts">${c.score} pkt</span></div>
      <div class="cs-level">${esc(c.level.name)}</div>
      <div class="cr-bar"><i style="width:${p}%"></i></div>
      <div class="dim" style="font-size:13px;margin-top:6px">${c.next ? `Do poziomu <b>${esc(c.next.name)}</b> brakuje ${c.next.from - c.score} pkt` : 'Najwyższy poziom – gratulacje!'}</div>
      <div class="cs-pills">
        <div class="stat-pill"><span class="muted">Limit kredytu</span><span>${c.limit ? amt(c.limit) : 'brak'}</span></div>
        <div class="stat-pill"><span class="muted">Oprocentowanie</span><span>${c.limit ? pct(c.rate) : '–'}</span></div>
      </div>
    </div>`;
  }

  function loanCard(d) {
    const l = d.loan, c = d.credit;
    if (!d.enabled && (!l || l.status === 'pending')) {
      return `<div class="card"><h3>${I.bank}Kredyty są wyłączone</h3><p class="muted">Administrator chwilowo wyłączył udzielanie kredytów.</p>
        ${l ? `<button class="btn" data-cr="cancel">Wycofaj wniosek</button>` : ''}</div>`;
    }
    if (!l) {
      if (!c.limit) return `<div class="card"><h3>${I.bank}Wniosek o kredyt</h3><p class="muted">Twoja zdolność kredytowa jest zbyt niska, żeby wziąć kredyt. Porozmawiaj z administratorem.</p></div>`;
      const def = Math.min(c.limit / 100, 100);
      return `<form class="card" id="cr-form"><h3>${I.bank}Wniosek o kredyt</h3>
        <div class="field"><label for="cr-amount">Kwota <span class="dim">maks. ${fmt(c.limit)} ŻK</span></label>
          <div class="input-wrap"><input class="input" id="cr-amount" type="number" min="1" max="${c.limit / 100}" step="any" value="${def}" required><span class="suffix">${coin()}</span></div></div>
        <div class="field"><label>Okres spłaty</label>
          <div class="seg" id="cr-days">${d.terms.map((t) => `<button type="button" data-d="${t}" class="${t === 7 ? 'active' : ''}">${t} ${t === 1 ? 'dzień' : 'dni'}</button>`).join('')}</div></div>
        <div class="field"><label for="cr-note">Na co? <span class="dim">opcjonalnie, zobaczy admin</span></label>
          <input class="input" id="cr-note" maxlength="200" placeholder="np. odegram się w ruletce"></div>
        <div class="cr-sum" id="cr-sum"></div>
        <button class="btn btn-green btn-lg btn-block" type="submit">${I.bank}Złóż wniosek</button>
        <p class="dim" style="font-size:13px;margin:10px 0 0">Wniosek rozpatruje administrator – może zmienić kwotę, oprocentowanie lub termin. Żetony dostaniesz dopiero, gdy przyjmiesz jego ofertę.</p>
      </form>`;
    }
    const terms = `<div class="cr-terms">
      <div><span class="muted">Kwota</span><b>${amt(l.amount)}</b></div>
      <div><span class="muted">Oprocentowanie</span><b>${pct(l.rate)} <span class="dim">(${fmt(interest(l.amount, l.rate))} ŻK)</span></b></div>
      <div><span class="muted">Do spłaty</span><b>${amt(l.amount + interest(l.amount, l.rate))}</b></div>
      <div><span class="muted">Okres spłaty</span><b>${l.days} ${l.days === 1 ? 'dzień' : 'dni'}</b></div>
    </div>`;
    if (l.status === 'pending') {
      return `<div class="card"><h3>${I.history}Wniosek wysłany</h3>${terms}
        ${l.note ? `<p class="muted" style="margin:0 0 12px">Twoja notatka: „${esc(l.note)}”</p>` : ''}
        <div class="notice" style="margin:0 0 14px">${I.shield}<div><b>Czeka na decyzję administratora</b>Odśwież stronę później – gdy admin zaakceptuje wniosek, zobaczysz tu ofertę do przyjęcia.</div></div>
        <button class="btn" data-cr="cancel">Wycofaj wniosek</button></div>`;
    }
    if (l.status === 'offered') {
      return `<div class="card cr-offer"><h3>${I.gift}Masz ofertę kredytu!</h3>${terms}
        ${l.requested && l.requested !== l.amount ? `<p class="muted" style="margin:0 0 8px">Wnioskowałeś o ${fmt(l.requested)} ŻK – administrator zmienił warunki.</p>` : ''}
        ${l.adminNote ? `<p class="muted" style="margin:0 0 12px">Od administratora: „${esc(l.adminNote)}”</p>` : ''}
        <p class="dim" style="font-size:13px">Termin spłaty liczy się od chwili przyjęcia. Po terminie doliczamy jednorazową karę ${pct(d.lateFeePct)} kwoty kredytu i tracisz 100 pkt zdolności.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-green btn-lg" data-cr="accept">${I.wallet}Przyjmij kredyt</button>
          <button class="btn btn-lg btn-ghost" data-cr="cancel">Odrzuć</button></div></div>`;
    }
    // aktywny
    const now = Date.now();
    const paidPct = Math.min(100, (l.repaid / l.totalDue) * 100);
    return `<div class="card ${l.overdue ? 'cr-overdue' : ''}"><h3>${I.bank}Twój kredyt</h3>
      <div class="cr-remaining"><span class="muted">Zostało do spłaty</span><b>${amt(l.remaining)}</b></div>
      <div class="cr-bar"><i style="width:${paidPct}%"></i></div>
      <div class="dim" style="font-size:13px;margin:6px 0 14px">Spłacono ${fmt(l.repaid)} z ${fmt(l.totalDue)} ŻK · kredyt ${fmt(l.amount)} ŻK, ${pct(l.rate)}${l.late ? ` + kara ${pct(d.lateFeePct)}` : ''}</div>
      ${l.overdue ? `<div class="notice danger" style="margin:0 0 14px">${I.shield}<div><b>Termin minął ${dateTime(l.dueAt)}</b>Doliczyliśmy karę i odjęliśmy 100 pkt zdolności. Spłać jak najszybciej.</div></div>`
        : `<div class="stat-pill" style="margin-bottom:14px"><span class="muted">Termin spłaty</span><span>${dateTime(l.dueAt)} · za ${left(l.dueAt - now)}</span></div>`}
      <div class="field"><label for="cr-pay">Kwota spłaty <span class="dim">na koncie: ${fmt(state.user.balance)} ŻK</span></label>
        <div class="input-group"><div class="input-wrap"><input class="input" id="cr-pay" type="number" min="0.01" step="any" value="${Math.min(l.remaining, state.user.balance) / 100}"><span class="suffix">${coin()}</span></div></div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-blue btn-lg" data-cr="repay">Spłać</button>
        <button class="btn btn-green btn-lg" data-cr="repayall">Spłać całość (${fmt(l.remaining)} ŻK)</button></div>
      <p class="dim" style="font-size:13px;margin:12px 0 0">${l.late ? 'Kredyt jest po terminie – za spłatę dostaniesz już tylko 10 pkt.' : 'Im szybciej spłacisz całość (licząc od przyjęcia kredytu), tym więcej punktów zdolności dostaniesz – do 100 pkt.'}</p>
    </div>`;
  }

  function historyTable(list) {
    if (!list.length) return '<div class="empty">Nie masz jeszcze żadnych zakończonych kredytów.</div>';
    return `<div class="table-wrap"><table class="tbl"><thead><tr><th>Data</th><th class="num">Kwota</th><th class="num">Oproc.</th><th class="num">Spłacono</th><th>Status</th><th class="num">Zdolność</th></tr></thead><tbody>
      ${list.map((l) => `<tr><td class="muted">${dateTime(l.closedAt || l.createdAt)}</td><td class="num">${amt(l.amount)}</td><td class="num">${pct(l.rate)}</td>
        <td class="num">${l.repaid ? amt(l.repaid) : '–'}</td><td>${statusBadge(l.status)}${l.late ? ' <span class="badge blocked">po terminie</span>' : ''}</td>
        <td class="num">${l.points ? pts(l.points) : '<span class="dim">–</span>'}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  route('credit', (view) => {
    if (!state.user) {
      view.innerHTML = `<h1 class="page-title">${I.bank}Kredyt</h1>
        <div class="card" style="text-align:center;padding:40px"><h3>Zaloguj się, aby wziąć kredyt</h3>
        <p class="muted">Pożycz żetony od kasyna, oddaj z procentem i buduj swoją zdolność kredytową.</p>
        <button class="btn btn-green" id="cr-login">Zaloguj się</button></div>`;
      $('#cr-login').onclick = () => authModal('login');
      return;
    }
    view.innerHTML = `<h1 class="page-title">${I.bank}Kredyt</h1><div id="cr-body"><div class="empty">Ładowanie…</div></div>`;
    let data = null, busy = false, alive = true;
    onLeave(() => { alive = false; clearInterval(poll); });

    async function act(path, body, ok) {
      if (busy) return;
      busy = true;
      $$('#cr-body button').forEach((b) => (b.disabled = true));
      try {
        const r = await api(path, body);
        if (ok) ok(r);
        draw(r);
      } catch (e) { toast(e.message, 'err'); draw(data); } finally { busy = false; }
    }

    function draw(d) {
      if (!alive || !d) return;
      data = d;
      if (d.user) setUser(d.user);
      const c = d.credit;
      $('#cr-body').innerHTML = `
        <div class="credit-grid">${scoreCard(c)}${loanCard(d)}</div>
        <div class="section"><div class="section-head"><h2>${I.list}Jak to działa</h2></div>
          <div class="card cr-how">
            <div><b>1. Wniosek</b><span>Wybierasz kwotę (do swojego limitu) i okres spłaty: 1, 3, 7 lub 14 dni.</span></div>
            <div><b>2. Decyzja admina</b><span>Administrator akceptuje wniosek (może zmienić warunki) albo go odrzuca.</span></div>
            <div><b>3. Przyjęcie</b><span>Klikasz „Przyjmij kredyt” i dostajesz żetony. Od tej chwili liczy się termin.</span></div>
            <div><b>4. Spłata</b><span>Oddajesz kwotę z odsetkami – w całości lub w ratach, kiedy chcesz przed terminem.</span></div>
            <div><b>Zdolność kredytowa</b><span>Spłata w terminie daje 30–100 pkt: im szybciej oddasz, tym więcej (pełna premia przy spłacie od razu, zero premii po 7 dniach). Mały kredyt względem limitu daje mniej punktów. Spóźnienie: −100 pkt i kara ${pct(d.lateFeePct)} kwoty.</span></div>
          </div></div>
        <div class="section"><div class="section-head"><h2>${I.crown}Poziomy zdolności</h2></div>${levelsTable(c)}</div>
        <div class="section"><div class="section-head"><h2>${I.history}Twoje kredyty</h2></div>${historyTable(d.history)}</div>`;

      const f = $('#cr-form');
      if (f) {
        let days = 7;
        const sum = () => {
          const a = Math.round((Number($('#cr-amount').value) || 0) * 100);
          const i = interest(a, c.rate);
          $('#cr-sum').innerHTML = `<div><span class="muted">Odsetki (${pct(c.rate)})</span><b>${fmt(i)} ŻK</b></div>
            <div><span class="muted">Do spłaty</span><b>${fmt(a + i)} ŻK</b> <span class="dim">≈ ${pln(a + i)}</span></div>
            <div><span class="muted">Termin</span><b>${days} ${days === 1 ? 'dzień' : 'dni'} od przyjęcia</b></div>`;
        };
        $$('#cr-days button').forEach((b) => (b.onclick = () => {
          days = +b.dataset.d;
          $$('#cr-days button').forEach((x) => x.classList.toggle('active', x === b));
          sum();
        }));
        $('#cr-amount').oninput = sum;
        sum();
        f.onsubmit = (e) => {
          e.preventDefault();
          act('/credit/request', { amount: Number($('#cr-amount').value), days, note: $('#cr-note').value.trim() || null },
            () => toast('Wniosek wysłany – czeka na decyzję administratora', 'ok'));
        };
      }
      $$('[data-cr]', view).forEach((b) => (b.onclick = () => {
        const a = b.dataset.cr;
        if (a === 'cancel') {
          const offer = data.loan?.status === 'offered';
          if (!confirm(offer ? 'Odrzucić ofertę kredytu?' : 'Wycofać wniosek o kredyt?')) return;
          act('/credit/cancel', {}, () => toast(offer ? 'Oferta odrzucona' : 'Wniosek wycofany', 'ok'));
        } else if (a === 'accept') {
          act('/credit/accept', {}, (r) => { Sound.play('bonus'); toast(`Kredyt przyjęty – dostałeś ${fmt(r.received)} ŻK`, 'ok'); });
        } else if (a === 'repay' || a === 'repayall') {
          const body = a === 'repayall' ? { amount: null } : { amount: Number($('#cr-pay').value) };
          if (a === 'repay' && !(body.amount > 0)) { toast('Podaj kwotę spłaty', 'err'); return; }
          act('/credit/repay', body, (r) => {
            Sound.play(r.closed ? 'win' : 'chip');
            toast(r.closed ? `Kredyt spłacony! Zdolność kredytowa: +${r.pointsGained} pkt` : `Wpłacono ${fmt(r.paid)} ŻK`, 'ok');
          });
        }
      }));
    }

    const load = () => api('/credit').then(draw).catch((e) => { if (alive) $('#cr-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
    load();
    // gdy czekamy na decyzję admina, sprawdzamy co jakiś czas
    const poll = setInterval(() => { if (!busy && data?.loan?.status === 'pending') api('/credit').then(draw).catch(() => {}); }, 15000);
  });

  return { STATUS, statusBadge, pct, left };
})();
