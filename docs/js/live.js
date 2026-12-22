/* Diabełskie Kasyno – gry wieloosobowe: ruletka na żywo, crash, giełda i blackjack przy stole.
   Rundy prowadzi baza według własnego zegara; strona co chwilę pobiera stan stołu. */
'use strict';

// Osobny zegar i jedna pętla odczytu na ekran. Wznowienie nigdy nie powtarza ruchu gracza.
function liveConnection(view, statePath, apply, options = {}) {
  const note = document.createElement('div');
  note.className = 'live-connection';
  note.setAttribute('role', 'alert');
  note.textContent = 'Brak połączenia. Czekamy na aktualne dane z gry.';
  note.hidden = true;
  (document.querySelector('.topbar') || view).append(note);

  let offset = null, frozen = null, stopped = false;
  let reads = 0;
  let issued = 0, accepted = 0, generation = 0, timer = 0, cycle = 0;
  const now = () => frozen ?? (Date.now() + (offset || 0));
  function pause() {
    if (stopped) return;
    generation++; // odpowiedź sprzed przerwy nie może wznowić gry
    if (frozen !== null) return;
    frozen = now();
    note.hidden = false;
    options.lock?.(true);
  }

  async function load(path, body) {
    const read = path === statePath;
    if (stopped || (!read && frozen !== null)) throw new Error('Brak połączenia z grą.');
    const id = ++issued, start = Date.now(), gen = generation;
    // App.api ponawia nieudane odczyty. Ograniczamy też czas wskazań z ostatniej rundy,
    // gdy sieć milczy bez błędu i przeglądarka nie zgłosiła zdarzenia offline.
    const current = () => !stopped && gen === generation && id > accepted && (!read || id === issued);
    if (read) reads++;
    // Po zmianie wykresu w trakcie przerwy wolny odczyt nie może zatrzymać pętli.
    // Dopuszczamy tylko jeden równoległy odczyt, nigdy ponowienie zlecenia.
    const recover = read && frozen !== null && reads === 1 && options.recoverAfter;
    const guard = setTimeout(() => {
      if (!current()) return;
      if (recover && reads === 1 && navigator.onLine) {
        schedule(0);
        return;
      }
      // Jeden dodatkowy odczyt na początku przerwy. Nie czekaj na długi timeout
      // poprzedniego, ale też nie dokładaj kolejnych zapytań, gdy sieć milczy.
      const first = frozen === null;
      pause();
      if (first && read) schedule(1000);
    }, recover || 5000);
    let r, params;
    try {
      params = options.params ? options.params(body, read) : body;
      r = await App.api(path, params);
      if (!Number.isFinite(r?.now)) throw new Error('Brak aktualnych danych z gry.');
    } catch (e) {
      if (current() && read) pause();
      throw e;
    } finally {
      clearTimeout(guard);
      if (read) reads--;
    }

    if (!current()) {
      if (!read && gen !== generation) throw new Error('Połączenie przerwane. Sprawdź wynik przed kolejnym ruchem.');
      return r;
    }
    if (read && options.outdated?.(params)) {
      schedule(100);
      return r;
    }
    accepted = id;
    const resumed = frozen !== null;
    const off = r.now - Math.round((start + Date.now()) / 2);
    offset = options.smooth && !resumed && offset !== null && Math.abs(off - offset) <= 2000
      ? Math.round(offset * 0.8 + off * 0.2) : off;
    frozen = null;
    if (resumed) options.lock?.(false);
    apply(r, resumed);
    note.hidden = true;
    return r;
  }

  let interval, busy;
  function schedule(ms) {
    clearTimeout(timer);
    cycle++;
    if (!stopped) timer = setTimeout(refresh, ms);
  }
  async function refresh() {
    clearTimeout(timer);
    if (stopped) return;
    const n = ++cycle;
    if (!document.hidden && !busy() && (!options.recoverAfter || reads < 2)) {
      try { await load(statePath); } catch { /* kolejna próba tylko dla odczytu */ }
    }
    if (!stopped && n === cycle) timer = setTimeout(refresh, typeof interval === 'function' ? interval() : interval);
  }
  function poll(ms, isBusy) {
    interval = ms;
    busy = isBusy;
    window.addEventListener('offline', pause);
    window.addEventListener('online', refresh);
    if (!navigator.onLine) pause();
    refresh();
  }
  App.onLeave(() => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener('offline', pause);
    window.removeEventListener('online', refresh);
    note.remove();
  });
  return { now, load, poll, refresh, schedule, get reading() { return reads > 0; }, get paused() { return frozen !== null; } };
}

(() => {
  const { I, fmt, nk, $, onLeave, setUser, state } = App;

  const fmtX = (m) => Number(m).toFixed(2).replace('.', ',') + '×';

  /** Odświeża saldo w nagłówku tylko, gdy się zmieniło. */
  function syncUser(u) {
    if (u && state.user && (u.balance !== state.user.balance || u.wagered !== state.user.wagered || u.approved !== state.user.approved
      || JSON.stringify(u.tokens || {}) !== JSON.stringify(state.user.tokens || {}))) setUser(u);
  }
  const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));
  const liveBadge = '<span class="live-badge"><i></i>NA ŻYWO</span>';

  function resultsList(players, opts = {}) {
    if (!players || !players.length) return `<div class="empty" style="padding:14px">${opts.empty || 'Nikt nie grał w tej rundzie.'}</div>`;
    return `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th class="num">Stawka</th>${opts.mult ? '<th class="num">Wypłata</th>' : ''}<th class="num">Wygrana</th></tr></thead><tbody>
      ${players.map((p) => `<tr class="${p.mine ? 'me' : ''}"><td><b>${nk(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
        <td class="num">${fmt(p.bet)}</td>
        ${opts.mult ? `<td class="num">${p.status === 'cashed' ? fmtX(p.cashout) : p.status === 'lost' ? `<span class="neg">${opts.lost || 'wybuch'}</span>` : '<span class="dim">w grze…</span>'}</td>` : ''}
        <td class="num ${p.payout > 0 ? 'pos' : 'dim'}">${p.payout > 0 ? '+' + fmt(p.payout) : '–'}</td></tr>`).join('')}
      </tbody></table>`;
  }

  /** Czat stołu i hash rundy w panelu bocznym gry na żywo. Zwraca funkcję aktualizującą hash. */
  function liveExtras(view, room) {
    const side = $('.game-side', view);
    const fairEl = document.createElement('div');
    fairEl.className = 'fair-mini';
    side.appendChild(fairEl);
    const host = document.createElement('div');
    side.appendChild(host);
    if (typeof Social !== 'undefined') onLeave(Social.chat(host, room));
    let last = '';
    return (f) => {
      const key = JSON.stringify(f || null);
      if (!f || key === last) return;
      last = key;
      const p = f.prev;
      const link = p && p.seed ? `#/fair?${new URLSearchParams({ game: room, seed: p.seed, client: room, nonce: p.round, hash: p.hash })}` : '';
      fairEl.innerHTML = `${I.shield}<div>${f.hash ? `Hash rundy ${f.round}: <code class="mono">${f.hash.slice(0, 18)}…</code>` : 'Hash rundy pojawi się przy pierwszym zakładzie'}
        ${link ? `<br><span class="dim">Poprzednia runda: ziarno ujawnione –</span> <a href="${link}">sprawdź</a>` : ''}</div>`;
    };
  }

  function niceStep(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    const n = x / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }

  // Odczyty kursu mogą odświeżać przyciski także w trakcie blokady.
  function orderCooldown(render) {
    const timers = new Map();
    function start(kind) {
      timers.set(kind, setTimeout(() => {
        timers.delete(kind);
        render();
      }, 600));
    }
    onLeave(() => timers.forEach(clearTimeout));
    return { start, active: (kind) => timers.has(kind) };
  }

  window.Live = { fmtX, syncUser, secs, liveBadge, resultsList, liveExtras, niceStep, orderCooldown };
})();
