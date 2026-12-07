/* Diabełskie Kasyno – reklamy Google AdSense.
   • Banery (jednostka displayowa) na stronie głównej, w Promocjach i w Klubie VIP – nigdy w środku gry,
     żeby nie było przypadkowych kliknięć.
   • Reklama z nagrodą (AdSense H5 Games, Ad Placement API: adBreak type 'reward') – gracz sam klika,
     wie z góry, ile dostanie, i może zrezygnować. Żetony dopisuje serwer (dzienny limit i przerwa).
   Wszystko włącza i ustawia administrator (Admin → Ustawienia → Reklamy). */
(() => {
  const { state, $, $$, esc, fmt, toast, api, setUser, I } = App;

  const cfg = () => state.config?.ads || null;
  const on = () => !!(cfg() && /^ca-pub-\d{10,20}$/.test(cfg().client || ''));

  let loading = null;
  /** Wczytuje skrypt AdSense (raz). Wynik: true, gdy się udało (false np. przy blokerze reklam). */
  function load() {
    if (!on()) return Promise.resolve(false);
    if (loading) return loading;
    const c = cfg();
    window.adsbygoogle = window.adsbygoogle || [];
    // Ad Placement API: adBreak/adConfig to po prostu wpisy do kolejki adsbygoogle
    window.adBreak = window.adConfig = function (o) { window.adsbygoogle.push(o); };
    loading = new Promise((resolve) => {
      const s = document.createElement('script');
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(c.client);
      s.setAttribute('data-ad-client', c.client);
      s.setAttribute('data-ad-frequency-hint', '30s');
      if (c.test) s.setAttribute('data-adbreak-test', 'on');
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
    window.adConfig({ preloadAdBreaks: 'on', sound: 'on' });
    return loading;
  }

  /** Miejsce na baner (pusty tekst, gdy reklamy są wyłączone albo nie ustawiono jednostki). */
  function slot(extra = '') {
    const c = cfg();
    if (!on() || !c.slot) return '';
    return `<div class="ad-box ${extra}"><div class="ad-label">Reklama</div>
      <ins class="adsbygoogle" style="display:block" data-ad-client="${esc(c.client)}" data-ad-slot="${esc(c.slot)}"
        data-ad-format="auto" data-full-width-responsive="true"${c.test ? ' data-adtest="on"' : ''}></ins></div>`;
  }
  /** Uruchamia banery wstawione do `root`. */
  function fill(root = document) {
    const list = $$('ins.adsbygoogle:not([data-dk])', root);
    if (!list.length) return;
    load().then((ok) => {
      list.forEach((el) => {
        el.dataset.dk = '1';
        if (!ok) { el.closest('.ad-box')?.remove(); return; }
        try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* brak miejsca / bloker */ }
      });
    });
  }

  const rewardOn = () => on() && cfg().reward && state.user?.ads;
  /** Wiersz „Obejrzyj reklamę → +X ŻK” (portfel, promocje). */
  function rewardRow() {
    if (!rewardOn()) return '';
    const a = state.user.ads, wait = a.nextAt > Date.now();
    const can = a.left > 0 && !wait && state.user.approved !== false;
    return `<div class="stat ad-reward" style="background:var(--bg);margin-bottom:10px;display:flex;align-items:center;gap:12px">
      <div style="flex:1"><div class="k">Reklama za żetony <span class="dim">· ${a.left}/${a.daily} na dziś</span></div>
        <div style="font-weight:800">+${fmt(a.amount)} ŻK</div>
        <div class="s">${a.left <= 0 ? `Limit wykorzystany${a.nextAt ? ' – kolejna ' + App.dateTime(a.nextAt) : ''}`
          : wait ? 'Następna: ' + App.dateTime(a.nextAt) : 'Obejrzyj krótką reklamę do końca i odbierz żetony.'}</div></div>
      <button class="btn btn-gold" data-ad-reward ${can ? '' : 'disabled'}>${I.play}Obejrzyj</button></div>`;
  }

  let busy = false;
  async function watch(btn, onDone) {
    if (busy) return;
    busy = true;
    if (btn) btn.disabled = true;
    const done = () => { busy = false; if (btn) btn.disabled = false; onDone?.(); };
    const ok = await load();
    if (!ok || typeof window.adBreak !== 'function') {
      toast('Reklama się nie wczytała – może masz włączone blokowanie reklam?', 'err');
      done(); return;
    }
    let shown = false, claim = null;
    const wasOn = window.Sound?.enabled;
    window.adBreak({
      type: 'reward',
      name: 'zetony-za-reklame',
      beforeAd: () => { if (wasOn) window.Sound.toggle(); },
      afterAd: () => { if (wasOn && !window.Sound.enabled) window.Sound.toggle(); },
      beforeReward: (showAdFn) => { shown = true; showAdFn(); },
      adDismissed: () => toast('Reklama przerwana – tym razem bez nagrody', 'err'),
      adViewed: () => {
        claim = api('/ads/reward', {}).then((r) => {
          setUser(r.user);
          toast(`+${fmt(r.amount)} ŻK za obejrzenie reklamy. Dzięki!`, 'ok');
        }, (ex) => toast(ex.message, 'err'));
      },
      adBreakDone: async () => {
        if (!shown) toast('Teraz nie ma reklamy do pokazania – spróbuj za kilka minut', 'err');
        await claim;   // odśwież widok dopiero po dopisaniu żetonów
        done();
      },
    });
  }
  /** Podpina przyciski „Obejrzyj” w `root`. */
  function bindReward(root, onDone) {
    $$('[data-ad-reward]', root).forEach((b) => (b.onclick = () => watch(b, onDone)));
  }

  /** Karta w Promocjach. */
  function promoCard() {
    if (!rewardOn()) return '';
    const a = state.user.ads, wait = a.nextAt > Date.now();
    const can = a.left > 0 && !wait && state.user.approved !== false;
    return `<div class="promo-card" style="background:radial-gradient(circle at 85% 30%, rgba(255,122,26,.35), transparent 45%), linear-gradient(120deg, #5a2a0a, #1e0a10)">
      <div style="flex:1;min-width:220px">
        <div class="tag">#REKLAMA ZA ŻETONY</div>
        <h3>+${fmt(a.amount)} ŻK za obejrzenie reklamy</h3>
        <p class="muted" style="margin:0 0 16px">Obejrzyj krótką reklamę do końca, a żetony trafią na Twoje saldo. Do ${a.daily} reklam na dobę – zostało ${a.left}.</p>
        <button class="btn btn-gold btn-lg" data-ad-reward ${can ? '' : 'disabled'}>${I.play}${a.left <= 0 ? 'Limit wykorzystany' : wait ? 'Następna: ' + App.dateTime(a.nextAt) : 'Obejrzyj reklamę'}</button>
      </div></div>`;
  }

  window.Ads = { load, slot, fill, rewardRow, promoCard, bindReward, on };
})();
