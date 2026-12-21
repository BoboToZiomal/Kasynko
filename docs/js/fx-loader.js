/* Diabełskie Kasyno – silnik efektów: lekki skrypt ładowany na każdej stronie (bez three.js i GSAP).
   - ustawienia efektów na tym urządzeniu: poziom „pełne / lekkie / wyłączone” i „Szybkie animacje” (turbo ~3×),
     przy prefers-reduced-motion domyślnie „lekkie” (bez wstrząsów i błysków, mniej cząsteczek),
   - leniwe ładowanie modułu js/fx/index.js (three.js + GSAP) dopiero przy pierwszym efekcie w grze,
   - strona demo efektów: WYŁĄCZNIE localhost + ?fx-demo=1 (na produkcji moduł demo nie jest nawet pobierany).
   Wywołania FX.win(…), FX.bigWin(…), FX.explosion(…) itd. zwracają Promise – gry nie muszą czekać na moduł. */
'use strict';

const FX = (() => {
  const VER = '162';                              // zwiększaj razem z ?v= w index.html
  const LEVELS = ['full', 'lite', 'off'];
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
  const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* brak dostępu */ } };
  const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  const subs = new Set();
  const emit = () => subs.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

  /** Poziom efektów: zapisany wybór gracza albo domyślny (lekkie przy ograniczonym ruchu w systemie). */
  function level() {
    const v = get('dk.fx.level', null);
    return LEVELS.includes(v) ? v : reducedMotion() ? 'lite' : 'full';
  }
  function setLevel(v) { if (!LEVELS.includes(v)) return; put('dk.fx.level', v); emit(); }
  const turbo = () => get('dk.fx.turbo', '0') === '1';
  function setTurbo(on) { put('dk.fx.turbo', on ? '1' : '0'); emit(); }
  /** Szybkie animacje w konkretnej grze: jej własny przełącznik (jeśli gracz go ustawił), inaczej ustawienie z profilu. */
  function fast(key) { const v = get(key, null); return v === null ? turbo() : v === 'true' || v === '1'; }

  let mod = null;
  const url = (f) => new URL(`js/fx/${f}?v=${VER}`, document.baseURI).href;
  const load = () => (mod ||= import(url('index.js')).catch((e) => { mod = null; throw e; }));
  // lekki moduł interfejsu (żetony do salda, awans VIP): tylko GSAP, bez three.js – także poza grami
  let hud = null;
  const games = {};
  const loadHud = () => (hud ||= import(url('hud.js')).catch((e) => { hud = null; throw e; }));
  const callHud = (name) => (...a) => (level() === 'off' ? Promise.resolve(null)
    : loadHud().then((m) => m[name](...a)).catch((e) => { console.warn('Efekty:', e?.message || e); return null; }));
  /** Wywołanie funkcji modułu po załadowaniu; błąd ładowania nie psuje gry (efekt po prostu się nie pokaże). */
  const call = (name) => (...a) => (level() === 'off' && name !== 'counter' ? Promise.resolve(null)
    : load().then((m) => m[name](...a)).catch((e) => { console.warn('Efekty:', e?.message || e); return null; }));

  function demoAllowed() {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return false;
    const q = new URLSearchParams(location.search || (location.hash.split('?')[1] || ''));
    return q.get('fx-demo') === '1';
  }
  // zmiana strony: trwające efekty znikają razem z grą
  window.addEventListener('hashchange', () => {
    if (mod) mod.then((m) => m.clear()).catch(() => {});
    if (hud) hud.then((m) => m.clear()).catch(() => {});
  });
  if (demoAllowed()) {
    const run = () => import(url('demo.js')).then((m) => m.mount()).catch((e) => console.warn('Demo efektów:', e));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  }

  return {
    VER, LEVELS,
    /** Próg ekranu wielkiej wygranej (×) – ten sam co „Duża” w js/fx/tiers.js. */
    BIG: 15,
    level, setLevel, turbo, setTurbo, fast,
    /** Tryb lekki albo wyłączony (bez wstrząsów, błysków, ruchów kamery) – także dla gier z własną sceną 3D. */
    reduced: () => level() !== 'full',
    enabled: () => level() !== 'off',
    /** Powiadomienie o zmianie ustawień: fn(). Zwraca funkcję wypisania. */
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    load,
    get loaded() { return !!mod; },
    win: call('win'), bigWin: call('bigWin'), coinRain: call('coinRain'), fireworks: call('fireworks'),
    explosion: call('explosion'), sparks: call('sparks'), shake: call('shake'), flash: call('flash'),
    confetti: call('confetti'), counter: call('counter'),
    /** Żetony lecące do salda: { from, payout, bet } albo { from, amount } (bonus). */
    toBalance: callHud('toBalance'),
    /** Oprawa konkretnej gry (js/fx/games/<nazwa>.js) – ładowana zawsze, także przy wyłączonych efektach
        (sama animacja gry zostaje, wyłączają się tylko efekty). Promise modułu albo null przy błędzie. */
    game: (name) => (games[name] ||= import(url('games/' + name + '.js')).catch((e) => { delete games[name]; console.warn('Oprawa gry:', e?.message || e); return null; })),
    /** Ekran awansu VIP: { level, index, bonusMult, next, nextBonusMult }. */
    vipUp: callHud('vipUp'),
    clear: () => (mod ? mod.then((m) => m.clear()) : Promise.resolve()),
    demoAllowed,
  };
})();
