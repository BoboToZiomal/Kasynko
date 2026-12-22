/* Diabełskie Kasyno – rdzeń aplikacji: połączenie z bazą, routing, układ strony, strona główna, konto. */
'use strict';

const App = (() => {
  const state = { user: null, config: null, lobby: null, route: '', shownBalance: null };
  const routes = {};
  let leaveHandlers = [];

  // ───────────────────────── ikony ─────────────────────────
  const svg = (inner, vb = '0 0 24 24') =>
    `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const I = {
    camera: svg('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>'),
    menu: svg('<path d="M4 6h16M4 12h10M4 18h16"/>'),
    home: svg('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
    casino: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 4v16"/><path d="M14.5 9.5c1-1 2.5-.3 2.5 1 0 1.5-2.5 3-2.5 3s-2.5-1.5-2.5-3c0-1.3 1.5-2 2.5-1z" fill="currentColor"/>'),
    roulette: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6M5.6 5.6l4.3 4.3M14.1 14.1l4.3 4.3M18.4 5.6l-4.3 4.3M9.9 14.1l-4.3 4.3"/>'),
    spade: svg('<path d="M12 3s7 5.5 7 10a4 4 0 0 1-6.5 3.1L13 21h-2l.5-4.9A4 4 0 0 1 5 13c0-4.5 7-10 7-10z" fill="currentColor" stroke="none"/>'),
    slots: svg('<rect x="3" y="5" width="15" height="14" rx="2"/><path d="M8 5v14M13 5v14"/><path d="M18 9h2a1 1 0 0 1 1 1v1M21 7v0"/><circle cx="21" cy="6" r="1.2" fill="currentColor"/>'),
    dice: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/><circle cx="16" cy="16" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="16" cy="8" r="1.4" fill="currentColor"/><circle cx="8" cy="16" r="1.4" fill="currentColor"/>'),
    gift: svg('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8S10.5 3 8 4s0 4 4 4zM12 8s1.5-5 4-4 0 4-4 4z"/>'),
    trophy: svg('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a3 3 0 0 0 4 3M16 6h4v1a3 3 0 0 1-4 3M12 13v4M8 20h8M9 17h6v3H9z"/>'),
    crown: svg('<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>'),
    history: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>'),
    shield: svg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
    cards: svg('<rect x="3" y="6" width="11" height="15" rx="2"/><path d="M8 6V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-5"/>'),
    poker: svg('<rect x="4.5" y="2.5" width="15" height="19" rx="2.5"/><path d="M12 7.2s4.2 3.1 4.2 5.8a2.3 2.3 0 0 1-3.7 1.8l.5 2.9h-2l.5-2.9A2.3 2.3 0 0 1 7.8 13c0-2.7 4.2-5.8 4.2-5.8z" fill="currentColor" stroke="none"/>'),
    horse: svg('<path d="M7 21l1.2-5.6C6 14 5 12 5.6 9.6L4 8.4l2-1.1C7 4.6 9.8 3 13 3.2l1.6-1.4.4 2.2c2.7 1.3 4.6 3.8 5 7.2l-2.3 1.2-1.9-2.4-1.6 1.6.8 2.7L17 21"/><circle cx="9.3" cy="7.4" r=".9" fill="currentColor" stroke="none"/><path d="M8.6 13.2h3.4M8.8 15.6h3"/>'),
    rlive: svg('<circle cx="11" cy="13" r="8"/><circle cx="11" cy="13" r="2.6"/><path d="M11 5v5.4M11 15.6V21M3 13h5.4M13.6 13H19M5.3 7.3l3.8 3.8M12.9 14.9l3.8 3.8M16.7 7.3l-3.8 3.8M9.1 14.9l-3.8 3.8"/><circle cx="20" cy="4" r="2.8" fill="currentColor" stroke="none"/>'),
    pchip: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'),
    fight: svg('<circle cx="6.5" cy="5.5" r="2.3"/><path d="M6.5 8v7L4 21M6.5 15l3 6M6.5 10.5l5 1.5"/><circle cx="17.5" cy="5.5" r="2.3"/><path d="M17.5 8v7l2.5 6M17.5 15l-3 6M17.5 10.5l-5 1.5"/>'),
    burst: svg('<path d="M12 2l2.2 5.3L20 6l-3 5 5 3-5.7 1.2L17 21l-5-3.5L7 21l.7-5.8L2 14l5-3-3-5 5.8 1.3z"/>'),
    hammer: svg('<path d="M14 4l6 6-2.5 2.5-6-6z"/><path d="M11.5 6.5L3 15l3 3 8.5-8.5"/><path d="M14 4l-1-1"/>'),
    road: svg('<path d="M7 3L4 21M17 3l3 18M12 4v3M12 10v3M12 16v3"/>'),
    drill: svg('<path d="M4 6h9l3 3-3 3H4z"/><path d="M16 9h3l2 0M8 12v4a2 2 0 0 0 2 2h1"/>'),
    pulse: svg('<path d="M3 12h4l2-6 4 12 2-6h6"/>'),
    live: svg('<circle cx="12" cy="12" r="3"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>'),
    book: svg('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M9 8h7M9 11.5h5"/>'),
    heart: svg('<path d="M12 20s-8-4.5-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.5 12 20 12 20z"/>'),
    wallet: svg('<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M7 6V4h10v2"/><circle cx="16.5" cy="14.5" r="1.3" fill="currentColor"/>'),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
    bell: svg('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>'),
    right: svg('<path d="M9 5l7 7-7 7"/>'),
    left: svg('<path d="M15 5l-7 7 7 7"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    logout: svg('<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11"/>'),
    key: svg('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>'),
    play: svg('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
    shuffle: svg('<path d="M3 7h3c4 0 6 10 10 10h5M17 3l4 4-4 4M3 17h3c1.5 0 2.7-1.4 3.7-3M21 7h-5c-1.5 0-2.7 1.4-3.7 3M17 13l4 4-4 4"/>'),
    flame: svg('<path d="M12 21a7 7 0 0 0 7-7c0-5-5-6-4-11-4 2-6 5-6 8-1-1-1.5-2-1.5-3C5 10 5 12 5 14a7 7 0 0 0 7 7z"/>'),
    star: svg('<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>'),
    users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .6 3.5 2.4 3.5 5.5"/>'),
    cog: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    list: svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    sound: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
    mute: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
    bomb: svg('<circle cx="10" cy="14" r="7"/><path d="M15 9l2-2M17 7c1-2 3-3 5-1"/>'),
    plinko: svg('<circle cx="12" cy="4" r="1.3" fill="currentColor"/><circle cx="8" cy="9" r="1.3" fill="currentColor"/><circle cx="16" cy="9" r="1.3" fill="currentColor"/><circle cx="4" cy="14" r="1.3" fill="currentColor"/><circle cx="12" cy="14" r="1.3" fill="currentColor"/><circle cx="20" cy="14" r="1.3" fill="currentColor"/><path d="M3 19h18v2H3z"/>'),
    bank: svg('<path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18"/>'),
    tower: svg('<path d="M6 21V9l2-2V3h2v2h4V3h2v4l2 2v12z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4M10 11h4"/>'),
    chart: svg('<path d="M3 3v18h18"/><path d="M6 16l4-5 3 3 4-6 3 4"/>'),
    rocket: svg('<path d="M3 20l5-5M4 21l2-2M3 17l4-4"/><path d="M9 15l-2-2c2-6 7-10 14-10 0 7-4 12-10 14z"/><circle cx="15" cy="9" r="1.6"/>'),
  };

  /** Żeton kalcyjny – ikona waluty. */
  function coin() {
    // Żeton kalcyjny: czerwono-czarny żeton kasynowy, bez napisu w środku.
    return `<svg viewBox="0 0 24 24" aria-label="ŻK"><circle cx="12" cy="12" r="11" fill="#d1153a"/><circle cx="12" cy="12" r="9.2" fill="none" stroke="#140d1e" stroke-width="3.6" stroke-dasharray="3.6 3.6"/><circle cx="12" cy="12" r="11" fill="none" stroke="#7a0a22" stroke-width="1"/><circle cx="12" cy="12" r="6.4" fill="#140d1e"/><circle cx="12" cy="12" r="6.4" fill="none" stroke="#ff4d6d" stroke-width="1.1"/><circle cx="12" cy="12" r="4.3" fill="none" stroke="#d1153a" stroke-width=".8" stroke-dasharray="1.2 1.2"/></svg>`;
  }

  /** Logo: żeton z diabelskimi rogami i widłami. */
  function logoSvg() {
    return `<svg viewBox="0 0 40 40" aria-hidden="true">
      <path d="M8.5 13 C5 8 5.5 3.5 7.5 1.5 C8 6 10 8.5 13.5 9.5z" fill="#ff3b55"/>
      <path d="M31.5 13 C35 8 34.5 3.5 32.5 1.5 C32 6 30 8.5 26.5 9.5z" fill="#ff3b55"/>
      <circle cx="20" cy="22" r="16.5" fill="#d1153a"/>
      <circle cx="20" cy="22" r="16.5" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="4.6 4"/>
      <circle cx="20" cy="22" r="10.5" fill="#140d1e"/>
      <path d="M20 15.5v13M15.6 16.5v3.2a4.4 4.4 0 0 0 8.8 0v-3.2M15.6 16.5l-1 1.4M24.4 16.5l1 1.4M20 15.5l-1 1.4M20 15.5l1 1.4" stroke="#f6c544" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  const BRAND = 'Diabełskie Kasyno';
  const logo = () => `<a href="#/" class="logo" aria-label="Diabełskie Kasyno – strona główna">${logoSvg()}<span class="logo-text">Diabełskie <span>Kasyno</span></span></a>`;

  // ───────────────────────── pomocnicze ─────────────────────────
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function fmt(cents) {
    return (cents / 100).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  /** Mnożnik po polsku, zawsze dwa miejsca: 2,00×. */
  const x2 = (v) => `${Number(v).toFixed(2).replace('.', ',')}×`;
  const amt = (cents, cls = '') => `<span class="coin-inline ${cls}">${coin()}${fmt(cents)}</span>`;
  function ago(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return 'przed chwilą';
    if (s < 3600) return `${Math.floor(s / 60)} min temu`;
    if (s < 86400) return `${Math.floor(s / 3600)} godz. temu`;
    return new Date(ts).toLocaleDateString('pl-PL');
  }
  const dateTime = (ts) => new Date(ts).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  // ───────────────────────── połączenie z bazą (Supabase RPC) ─────────────────────────
  // Strona jest statyczna (GitHub Pages). Cała logika gier i kont działa w bazie Supabase
  // jako funkcje dk_* – przeglądarka tylko je wywołuje, więc nie da się oszukać wyniku.
  const CFG = window.DK_CONFIG || {};
  const configured = () => /^https?:\/\//.test(CFG.supabaseUrl || '') && !!CFG.supabaseKey;

  const sessionKey = CFG.sessionKey || 'dk.token';
  const session = {
    mem: null,
    get() { try { return localStorage.getItem(sessionKey) ?? this.mem; } catch { return this.mem; } },
    set(t) { this.mem = t; try { if (t) localStorage.setItem(sessionKey, t); else localStorage.removeItem(sessionKey); } catch { /* brak dostępu */ } },
  };

  /** Losowy identyfikator tej przeglądarki – pomaga wykrywać zakładanie wielu kont na jednym urządzeniu. */
  function deviceId() {
    try {
      let id = localStorage.getItem('dk.device');
      if (!id) {
        id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9-]/g, '');
        localStorage.setItem('dk.device', id);
      }
      return id;
    } catch { return null; }
  }

  // Mapowanie ścieżek aplikacji na funkcje w bazie.
  const ROUTES = [
    [/^\/auth\/login$/, (m, b) => ['dk_login', { p_username: b.username, p_password: b.password, p_device: deviceId() }]],
    [/^\/auth\/register$/, (m, b) => ['dk_register', { p_username: b.username, p_password: b.password, p_device: deviceId() }]],
    [/^\/auth\/logout$/, () => ['dk_logout', {}]],
    [/^\/me$/, () => ['dk_me', {}]],
    [/^\/me\/password$/, (m, b) => ['dk_change_password', { p_old: b.oldPassword, p_new: b.newPassword }]],
    [/^\/bonus\/(hourly|daily|weekly|monthly)$/, (m) => ['dk_claim_bonus', { p_kind: m[1] }]],
    [/^\/games\/wheel\/spin$/, () => ['dk_wheel_spin', {}]],   // darmowe koło; /games/ = saldo pokazujemy dopiero, gdy koło stanie
    [/^\/rakeback$/, (m, b) => (b === undefined ? ['dk_rakeback', {}] : ['dk_rakeback_claim', {}])],
    [/^\/codes\/redeem$/, (m, b) => ['dk_redeem_code', { p_code: b.code }]],
    [/^\/admin\/codes$/, (m, b) => (b === undefined ? ['dk_admin_codes', {}] : ['dk_admin_code_save', {
      p_code: b.code, p_amount: b.amount, p_max_uses: b.maxUses ?? null, p_expires_at: b.expiresAt ?? null, p_active: b.active ?? true, p_note: b.note ?? null, p_hidden_spot: b.hiddenSpot ?? null }])],
    [/^\/hidden$/, () => ['dk_hidden_codes', {}]],
    [/^\/hidden\/claim$/, (m, b) => ['dk_hidden_claim', { p_spot: b.spot }]],
    [/^\/notifications$/, () => ['dk_notifications', {}]],
    [/^\/notifications\/read$/, (m, b) => ['dk_notifications_read', { p_id: b.id ?? null }]],
    [/^\/chat\/list$/, (m, b) => ['dk_chat_list', { p_room: b.room, p_after: b.after ?? 0 }]],
    [/^\/chat\/send$/, (m, b) => ['dk_chat_send', { p_room: b.room, p_body: b.body, p_after: b.after ?? 0 }]],
    [/^\/admin\/chat\/delete$/, (m, b) => ['dk_admin_chat_delete', { p_id: b.id }]],
    [/^\/challenges$/, () => ['dk_challenges', {}]],
    [/^\/stats$/, () => ['dk_my_stats', {}]],
    [/^\/profile$/, (m, b) => ['dk_profile', { p_username: b.username }]],
    [/^\/avatar$/, (m, b) => ['dk_avatar_set', { p_data: b.data }]],
    [/^\/recent$/, () => ['dk_recent_games', {}]],
    [/^\/avatars$/, (m, b) => ['dk_avatars', { p_names: b.names }]],
    [/^\/prestige$/, () => ['dk_prestige', {}]],
    [/^\/ads\/reward$/, () => ['dk_ad_reward', {}]],
    [/^\/prestige\/list$/, () => ['dk_prestige_list', {}]],
    [/^\/nickmarks$/, () => ['dk_nick_marks', {}]],
    [/^\/achievements$/, (m, b) => ['dk_achievements', { p_user: b?.user ?? null }]],
    [/^\/achievements\/claim$/, (m, b) => ['dk_ach_claim', { p_code: b?.code ?? null }]],
    [/^\/achievements\/feature$/, (m, b) => ['dk_ach_feature', { p_code: b?.code ?? null }]],
    [/^\/fair$/, () => ['dk_fair_state', {}]],
    [/^\/fair\/rotate$/, (m, b) => ['dk_fair_rotate', { p_client: b.client ?? null }]],
    [/^\/admin\/tokens$/, (m, b) => ['dk_admin_tokens', { p_user_id: b.userId, p_game: b.game, p_amount: b.amount, p_mode: b.mode ?? 'add', p_note: b.note ?? null }]],
    [/^\/admin\/codes\/delete$/, (m, b) => ['dk_admin_code_delete', { p_code: b.code }]],
    [/^\/config$/, () => ['dk_config', {}]],
    [/^\/lobby$/, () => ['dk_lobby', {}]],
    [/^\/leaderboard$/, () => ['dk_leaderboard', {}]],
    [/^\/history$/, () => ['dk_history', {}]],
    [/^\/games\/roulette\/spin$/, (m, b) => ['dk_roulette_spin', { p_bets: b.bets }]],
    [/^\/games\/dice\/roll$/, (m, b) => ['dk_dice_roll', { p_amount: b.amount, p_target: b.target, p_mode: b.mode }]],
    [/^\/games\/ustawka3d\/fight$/, (m, b) => ['dk_ustawka3d_fight', { p_amount: b.amount, p_side: b.side }]],
    [/^\/games\/slots\/spin$/, (m, b) => ['dk_slots_spin', { p_amount: b.amount }]],
    [/^\/games\/bonus\/next$/, (m, b) => ['dk_slot_bonus_next', { p_game: b.game }]],
    [/^\/games\/bonus\/state$/, (m, b) => ['dk_slot_bonus_state', { p_game: b.game }]],
    [/^\/games\/nvp\/spin$/, (m, b) => ['dk_nvp_spin', { p_amount: b.amount, p_side: b.side, p_buy: !!b.buy }]],
    [/^\/games\/zule\/spin$/, (m, b) => ['dk_zule_spin', { p_amount: b.amount, p_buy: !!b.buy }]],
    [/^\/roulette\/presets$/, () => ['dk_rpreset_list', {}]],
    [/^\/roulette\/presets\/save$/, (m, b) => ['dk_rpreset_save', { p_name: b.name, p_bets: b.bets }]],
    [/^\/roulette\/presets\/delete$/, (m, b) => ['dk_rpreset_delete', { p_name: b.name }]],
    [/^\/spin\/state$/, (m, b) => ['dk_spin_state', { p_table: b.table ?? null }]],
    [/^\/spin\/join$/, (m, b) => ['dk_spin_join', { p_amount: b.amount }]],
    [/^\/spin\/leave$/, () => ['dk_spin_leave', {}]],
    [/^\/spin\/bots$/, () => ['dk_spin_bots', {}]],
    [/^\/spin\/action$/, (m, b) => ['dk_spin_action', { p_action: b.action, p_amount: b.amount ?? null }]],
    [/^\/games\/cross$/, () => ['dk_cross_state', {}]],
    [/^\/games\/cross\/start$/, (m, b) => ['dk_cross_start', { p_amount: b.amount, p_difficulty: b.difficulty }]],
    [/^\/games\/cross\/step$/, () => ['dk_cross_step', {}]],
    [/^\/games\/cross\/cashout$/, () => ['dk_cross_cashout', {}]],
    [/^\/games\/drill$/, (m, b) => ['dk_drill', { p_amount: b.amount, p_target: b.target, p_pick: b.pick }]],
    [/^\/games\/forge\/spin$/, (m, b) => ['dk_forge_spin', { p_amount: b.amount, p_buy: b.buy || null }]],
    [/^\/games\/plinko\/drop$/, (m, b) => ['dk_plinko_drop', { p_amount: b.amount, p_risk: b.risk, p_rows: b.rows }]],
    [/^\/games\/baccarat$/, () => ['dk_bac_state', {}]],
    [/^\/games\/baccarat\/deal$/, (m, b) => ['dk_bac_deal', { p_bets: b.bets }]],
    [/^\/games\/baccarat\/shoe$/, (m, b) => ['dk_bac_shoe', { p_id: b.id }]],
    [/^\/games\/blackjack$/, () => ['dk_bj_state', {}]],
    [/^\/games\/blackjack\/deal$/, (m, b) => ['dk_bj_deal', { p_amount: b.amount }]],
    [/^\/games\/blackjack\/action$/, (m, b) => ['dk_bj_action', { p_action: b.action }]],
    [/^\/live\/roulette$/, () => ['dk_lr_state', {}]],
    [/^\/live\/roulette\/bet$/, (m, b) => ['dk_lr_bet', { p_bets: b.bets }]],
    [/^\/live\/roulette\/remove$/, (m, b) => ['dk_lr_remove', { p_bet: b.bet }]],
    [/^\/live\/roulette\/clear$/, () => ['dk_lr_clear', {}]],
    [/^\/live\/race$/, () => ['dk_race_state', {}]],
    [/^\/live\/race\/bet$/, (m, b) => ['dk_race_bet', { p_bets: b.bets, p_req: b.req }]],
    [/^\/live\/race\/clear$/, () => ['dk_race_clear', {}]],
    [/^\/live\/stock$/, (m, b) => ['dk_sx_state', { p_since: b?.since ?? 0 }]],
    [/^\/live\/stock\/buy$/, (m, b) => ['dk_sx_buy', { p_amount: b.amount, p_tp: b.tp ?? null, p_sl: b.sl ?? null, p_since: b.since ?? 0 }]],
    [/^\/live\/stock\/sell$/, (m, b) => ['dk_sx_sell', { p_part: b?.part ?? 1, p_since: b?.since ?? 0 }]],
    [/^\/live\/stock\/auto$/, (m, b) => ['dk_sx_auto', { p_tp: b.tp ?? null, p_sl: b.sl ?? null, p_since: b.since ?? 0 }]],
    [/^\/live\/stock24$/, (m, b) => ['dk_gx_state', { p_view: b?.view ?? 'WIG', p_since: b?.since ?? 0 }]],
    [/^\/live\/stock24\/open$/, (m, b) => ['dk_gx_open', { p_sym: b.sym, p_side: b.side, p_amount: b.amount, p_tp: b.tp ?? null, p_sl: b.sl ?? null, p_view: b.view ?? 'WIG', p_since: b.since ?? 0 }]],
    [/^\/live\/stock24\/close$/, (m, b) => ['dk_gx_close', { p_sym: b.sym, p_side: b.side, p_part: b.part ?? 1, p_view: b.view ?? 'WIG', p_since: b.since ?? 0 }]],
    [/^\/live\/stock24\/auto$/, (m, b) => ['dk_gx_auto', { p_sym: b.sym, p_side: b.side, p_tp: b.tp ?? null, p_sl: b.sl ?? null, p_view: b.view ?? 'WIG', p_since: b.since ?? 0 }]],
    [/^\/live\/stock24\/rank$/, () => ['dk_gx_rank', {}]],
    [/^\/games\/coinpush$/, () => ['dk_cp_state', {}]],
    [/^\/games\/coinpush\/drop$/, (m, b) => ['dk_cp_drop', { p_tier: b.tier, p_x: b.x ?? null }]],
    [/^\/live\/crash$/, () => ['dk_cr_state', {}]],
    [/^\/live\/crash\/bet$/, (m, b) => ['dk_cr_bet', { p_amount: b.amount, p_auto: b.auto ?? null }]],
    [/^\/live\/crash\/cashout$/, () => ['dk_cr_cashout', {}]],
    [/^\/live\/crash\/cancel$/, () => ['dk_cr_cancel', {}]],
    [/^\/live\/blackjack$/, () => ['dk_mbj_state', {}]],
    [/^\/live\/blackjack\/sit$/, (m, b) => ['dk_mbj_sit', { p_seat: b.seat ?? null }]],
    [/^\/live\/blackjack\/bet$/, (m, b) => ['dk_mbj_bet', { p_amount: b.amount }]],
    [/^\/live\/blackjack\/leave$/, () => ['dk_mbj_leave', {}]],
    [/^\/live\/blackjack\/cancel$/, () => ['dk_mbj_cancel', {}]],
    [/^\/live\/blackjack\/action$/, (m, b) => ['dk_mbj_action', { p_action: b.action }]],
    [/^\/games\/mines$/, () => ['dk_mines_state', {}]],
    [/^\/games\/mines\/start$/, (m, b) => ['dk_mines_start', { p_amount: b.amount, p_mines: b.mines }]],
    [/^\/games\/mines\/reveal$/, (m, b) => ['dk_mines_reveal', { p_tile: b.tile }]],
    [/^\/games\/mines\/cashout$/, () => ['dk_mines_cashout', {}]],
    [/^\/games\/tower$/, () => ['dk_tower_state', {}]],
    [/^\/games\/tower\/start$/, (m, b) => ['dk_tower_start', { p_amount: b.amount, p_difficulty: b.difficulty }]],
    [/^\/games\/tower\/pick$/, (m, b) => ['dk_tower_pick', { p_col: b.col }]],
    [/^\/games\/tower\/cashout$/, () => ['dk_tower_cashout', {}]],
    [/^\/admin\/stats$/, () => ['dk_admin_stats', {}]],
    [/^\/admin\/users$/, (m, b) => (b === undefined ? ['dk_admin_users', {}]
      : ['dk_admin_create_user', { p_username: b.username, p_password: b.password, p_is_admin: !!b.isAdmin }])],
    [/^\/admin\/users\/(\d+)\/balance$/, (m, b) => ['dk_admin_balance', { p_user_id: +m[1], p_mode: b.mode, p_amount: b.amount, p_note: b.note ?? null }]],
    [/^\/admin\/users\/(\d+)\/flags$/, (m, b) => ['dk_admin_flags', { p_user_id: +m[1], p_is_admin: b.isAdmin ?? null, p_is_blocked: b.isBlocked ?? null }]],
    [/^\/admin\/users\/(\d+)\/approve$/, (m, b) => ['dk_admin_approve', { p_user_id: +m[1], p_approve: !!b.approve }]],
    [/^\/admin\/users\/(\d+)\/delete$/, (m) => ['dk_admin_delete_user', { p_user_id: +m[1] }]],
    [/^\/admin\/users\/(\d+)\/access$/, (m) => ['dk_admin_access', { p_user_id: +m[1] }]],
    [/^\/admin\/reset-stats$/, (m, b) => ['dk_admin_reset_stats', { p_user_id: b.userId ?? null, p_all: !!b.all, p_vip: !!b.vip }]],
    [/^\/admin\/users\/(\d+)\/avatar$/, (m) => ['dk_admin_avatar_remove', { p_user_id: +m[1] }]],
    [/^\/admin\/users\/(\d+)\/password$/, (m, b) => ['dk_admin_password', { p_user_id: +m[1], p_password: b.password }]],
    [/^\/admin\/transactions(?:\?user=(\d+))?$/, (m) => ['dk_admin_transactions', { p_user_id: m[1] ? +m[1] : null }]],
    [/^\/admin\/bets(?:\?user=(\d+))?$/, (m) => ['dk_admin_bets', { p_user_id: m[1] ? +m[1] : null }]],
    [/^\/admin\/ledger$/, () => ['dk_admin_ledger', {}]],
    [/^\/admin\/player-bets$/, (m, b) => ['dk_admin_player_bets', { p_user_id: b.userId, p_game: b.game || null, p_before: b.before ?? null }]],
    [/^\/admin\/player-tx$/, (m, b) => ['dk_admin_player_tx', { p_user_id: b.userId, p_before: b.before ?? null }]],
    [/^\/admin\/settings$/, (m, b) => ['dk_admin_settings', { p_settings: b?.settings ?? null }]],
    [/^\/admin\/coinpush\/jackpot$/, (m, b) => ['dk_admin_cp_jackpot', { p_pool: b?.pool ?? null, p_start: b?.start ?? null }]],
    [/^\/admin\/games\/toggle$/, (m, b) => ['dk_admin_game_toggle', { p_game: b.game, p_enabled: !!b.enabled }]],
  ];

  // Odczyty można bezpiecznie powtórzyć po chwilowym błędzie sieci lub serwera.
  // Zakładów NIE powtarzamy po zerwanym połączeniu (mogły już przejść) – tylko gdy baza
  // jednoznacznie odrzuciła całe zapytanie (zakleszczenie / konflikt), co nic nie zmienia w saldzie.
  const READ_ONLY = new Set(['dk_config', 'dk_me', 'dk_rakeback', 'dk_lobby', 'dk_leaderboard', 'dk_history', 'dk_bj_state', 'dk_bac_state', 'dk_bac_shoe', 'dk_admin_ledger', 'dk_admin_player_bets', 'dk_admin_player_tx',
    'dk_lr_state', 'dk_race_state', 'dk_cr_state', 'dk_sx_state', 'dk_gx_state', 'dk_gx_rank', 'dk_cp_state', 'dk_mbj_state', 'dk_mines_state', 'dk_tower_state', 'dk_cross_state', 'dk_spin_state', 'dk_rpreset_list', 'dk_admin_stats', 'dk_admin_users', 'dk_admin_transactions', 'dk_admin_bets', 'dk_admin_access', 'dk_admin_codes', 'dk_slot_bonus_state', 'dk_notifications', 'dk_chat_list', 'dk_challenges', 'dk_my_stats', 'dk_achievements', 'dk_fair_state', 'dk_profile', 'dk_avatars', 'dk_prestige_list', 'dk_nick_marks', 'dk_recent_games', 'dk_hidden_codes']);
  const ROLLED_BACK = new Set(['40P01', '40001', '55P03', '57014']); // deadlock, serialization, lock timeout, cancel
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function api(path, body) {
    const route = ROUTES.find(([re]) => re.test(path));
    if (!route) throw new Error('Nieznana operacja: ' + path);
    const [fn, args] = route[1](path.match(route[0]), body);
    const headers = { 'Content-Type': 'application/json', apikey: CFG.supabaseKey };
    if (String(CFG.supabaseKey).startsWith('eyJ')) headers.Authorization = 'Bearer ' + CFG.supabaseKey;
    const readOnly = READ_ONLY.has(fn);
    const token = session.get(), order = ++requestNo, view = viewNo, account = accountNo;
    const checkSession = () => {
      if (account !== accountNo || token !== session.get()) throw new Error('Sesja uległa zmianie');
    };

    for (let attempt = 0; ; attempt++) {
      checkSession();
      const canRetry = attempt < (readOnly ? 3 : 2);
      let res;
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 20000) : 0;
      try {
        res = await fetch(CFG.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
          method: 'POST', headers, body: JSON.stringify({ p_token: token, ...args }), signal: ctrl?.signal,
        });
      } catch (e) {
        // zakład w wyścigu ma identyfikator żądania (p_req) – powtórzony nie pobierze stawki drugi raz
        if ((readOnly || (fn === 'dk_race_bet' && args.p_req)) && canRetry) { await wait(400 * (attempt + 1)); continue; }
        // unclear: nie wiadomo, czy serwer zdążył zapisać operację
        throw Object.assign(new Error(e?.name === 'AbortError'
          ? 'Baza danych nie odpowiada. Jeśli projekt Supabase był długo nieużywany, mógł zostać uśpiony – wejdź na supabase.com i kliknij „Restore project”.'
          : readOnly ? 'Brak połączenia z bazą danych. Sprawdź internet i spróbuj ponownie.'
            : 'Połączenie zostało przerwane. Sprawdź saldo i historię gier, zanim zagrasz ponownie.'), { unclear: true });
      } finally {
        clearTimeout(timer);
      }
      let data = null;
      try { data = await res.json(); } catch { /* brak treści */ }
      checkSession();
      if (!res.ok) {
        const transient = ROLLED_BACK.has(data?.code) || (readOnly && [502, 503, 504, 520, 522, 524].includes(res.status));
        if (transient && canRetry) { await wait(250 * (attempt + 1) + Math.random() * 200); continue; }
        if (res.status === 401) {
          session.set(null);
          resetBalance();
          if (state.user) { state.user = null; renderChrome(); }
        }
        if (res.status === 404 && data?.code === 'PGRST202') throw new Error('Baza nie jest skonfigurowana – uruchom plik supabase/schema.sql w Supabase.');
        if (res.status >= 500 || transient) throw Object.assign(new Error('Serwer jest chwilowo przeciążony – spróbuj ponownie za moment.'), { unclear: !transient });
        throw new Error(data?.message || `Błąd (${res.status})`);
      }
      if (data && data.error) throw new Error(data.error);
      // Na czas wdrożenia stara baza może jeszcze zwracać dawne oferty i zadania.
      if (fn === 'dk_notifications' || fn === 'dk_notifications_read') {
        for (const n of data?.items || []) {
          if (n.kind === 'loan' || n.link === '#/credit') {
            n.title = 'Powiadomienie archiwalne';
            n.body = null;
            n.link = '#/';
          } else if (n.kind === 'achievement' && n.body) {
            n.body = n.body.replace(/^Spłać kredyt (w terminie|w mniej niż godzinę)/, 'Odznaka archiwalna');
          }
        }
      }
      if ((fn === 'dk_achievements' || fn === 'dk_profile') && Array.isArray(data?.achievements)) {
        const summary = data.summary || data.achSummary;
        data.achievements = data.achievements.filter((badge) => {
          if (badge.code !== 'loan_repaid' && badge.code !== 'loan_fast') return true;
          if (!badge.unlockedAt) {
            if (summary) summary.maxPoints -= badge.points;
            return false;
          }
          badge.desc = 'Odznaka archiwalna';
          return true;
        });
      }
      if (data?.token) { session.set(data.token); resetBalance(); }
      // Zapamiętujemy odpowiedź przed animacją, bo po wyjściu jej zakończenie może już nie nastąpić.
      if (data?.user && Number.isFinite(data.user.balance)) {
        const u = data.user;
        snapshots.set(u, { order, account: accountNo, plinko: fn === 'dk_plinko_drop' });
        if (u.wheel) u.wheel.readyAt = Date.now() + Number(u.wheel.waitMs || 0);   // liczone od odpowiedzi – zegar urządzenia może się spieszyć
        if (path.startsWith('/games/') && !readOnly && currentBalance(u)) {
          if (view !== viewNo) setUser(u, true);
          // Bezpieczny krok w Minach, Wieży lub Przeprawie nie ma wypłaty ani końcowego setUser.
          else if (data.game?.status !== 'running') pendingUser = latestUser = u;
        }
      }
      if (fn === 'dk_logout') session.set(null);
      return data ?? {};
    }
  }

  function toast(msg, type = '') {
    if (type === 'err') Sound.play('error');
    // Ten sam komunikat już wisi (np. kilka stuknięć w zamkniętą planszę)? Nie dokładamy kolejnego – tylko wydłużamy jego czas.
    let el = [...$('#toasts').children].find((t) => t.textContent === msg && !t.classList.contains('out'));
    if (el) { clearTimeout(el._out); clearTimeout(el._rm); }
    else {
      el = document.createElement('div');
      el.className = `toast ${type}`;
      el.textContent = msg;
      $('#toasts').append(el);
    }
    el._out = setTimeout(() => el.classList.add('out'), 4000);
    el._rm = setTimeout(() => el.remove(), 4600);
  }

  // ───────────────────────── modale ─────────────────────────
  function openModal({ title, icon = '', body, hero = false, wide = false, onMount, onClose, cls = '' }) {
    const root = $('#modal-root');
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal${cls ? ' ' + cls : ''}" role="dialog" aria-modal="true" style="${wide === 'x' ? 'max-width:1060px' : wide ? 'max-width:620px' : ''}">
      <div class="modal-head">${icon}<span>${title}</span><button class="icon-btn close" aria-label="Zamknij">${I.close}</button></div>
      ${hero ? `<div class="modal-hero">${logo()}</div>` : ''}
      <div class="modal-body">${body}</div></div>`;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      onClose?.();
      document.removeEventListener('keydown', onKey);
      $$('[id]', back).forEach((e) => e.removeAttribute('id'));
      back.classList.add('closing'); back.inert = true;
      setTimeout(() => back.remove(), 260);
    };
    const onKey = (e) => { if (e.key === 'Escape' && !back.nextElementSibling) close(); };   // Esc zamyka tylko okienko na wierzchu
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    $('.close', back).onclick = close;
    document.addEventListener('keydown', onKey);
    root.append(back);
    onMount?.(back.querySelector('.modal'), close);
    if (matchMedia('(max-width: 1100px)').matches) $('.modal-head .close', back).focus({ preventScroll: true });
    else $('input', back)?.focus();
    return close;
  }

  /**
   * Okienko potwierdzenia w stylu kasyna (zamiast białego confirm/prompt przeglądarki).
   * Zwraca Promise: true/false, a z polem tekstowym (input) – wpisany tekst albo null po anulowaniu.
   */
  function ask(text, { title = 'Potwierdź', ok = 'Tak', cancel = 'Anuluj', danger = false, input = null } = {}) {
    return new Promise((resolve) => {
      let answer = input ? null : false;
      openModal({
        title, icon: danger ? I.shield : '', cls: 'ask-modal',
        body: `<p class="ask-text">${esc(text).replace(/\n/g, '<br>')}</p>
          ${input ? `<input class="input ask-input" value="${esc(input.value ?? '')}" placeholder="${esc(input.placeholder ?? '')}" autocomplete="off" ${input.type ? `type="${input.type}"` : ''}>` : ''}
          <div class="ask-actions"><button class="btn btn-ghost" data-a="no">${esc(cancel)}</button>
          <button class="btn ${danger ? 'btn-red' : 'btn-green'}" data-a="yes">${esc(ok)}</button></div>`,
        onClose: () => resolve(answer),
        onMount: (m, close) => {
          const inp = $('.ask-input', m);
          const yes = () => { answer = inp ? inp.value : true; close(); };
          $('[data-a="yes"]', m).onclick = yes;
          $('[data-a="no"]', m).onclick = close;
          if (inp) { inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') yes(); }); setTimeout(() => inp.select(), 0); }
          else setTimeout(() => $('[data-a="yes"]', m).focus(), 0);
        },
      });
    });
  }

  function authModal(mode = 'login') {
    const regOpen = state.config?.registrationOpen !== false;
    openModal({
      title: mode === 'login' ? 'Zaloguj się' : 'Zarejestruj się',
      hero: true,
      body: `
        ${regOpen ? `<div class="seg" style="margin-bottom:16px">
          <button data-m="login" class="${mode === 'login' ? 'active' : ''}">Logowanie</button>
          <button data-m="register" class="${mode === 'register' ? 'active' : ''}">Rejestracja</button>
        </div>` : ''}
        <form id="auth-form" autocomplete="on">
          <div class="form-error hidden"></div>
          <div class="field"><label for="a-user">Nazwa użytkownika</label>
            <input class="input" id="a-user" name="username" autocomplete="username" required minlength="3" maxlength="20"></div>
          <div class="field"><label for="a-pass">Hasło</label>
            <input class="input" id="a-pass" name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required minlength="${mode === 'login' ? 1 : 8}"${mode === 'login' ? '' : ' aria-describedby="a-pass-hint"'}>
            ${mode === 'login' ? '' : '<p class="field-hint" id="a-pass-hint">Co najmniej 8 znaków. Najlepiej kilka słów albo litery z cyframi.</p>'}</div>
          ${mode === 'login' ? '' : `<label class="check auth-terms"><input type="checkbox" name="terms" required>
            <span>Mam ukończone 18 lat i akceptuję <a href="regulamin.html" target="_blank" rel="noopener">Regulamin</a></span></label>`}
          <button class="btn btn-blue btn-block btn-lg" type="submit">${mode === 'login' ? 'Zaloguj się' : 'Załóż konto'}</button>
          <p class="form-note">${mode === 'login'
            ? 'Nie pamiętasz hasła? Administrator może je zresetować.'
            : 'Żetony powitalne dostaniesz po akceptacji konta przez administratora. Żetony to tylko waluta w grze – nie da się ich kupić ani wypłacić.'}</p>
        </form>`,
      onMount(modal, close) {
        $$('.seg button', modal).forEach((b) => (b.onclick = () => { close(); authModal(b.dataset.m); }));
        // komunikaty walidacji po polsku (przeglądarka pokazuje je w języku systemu)
        const pass = $('#a-pass', modal), terms = $('input[name=terms]', modal);
        const polish = () => {
          pass.setCustomValidity(mode === 'register' && pass.value && pass.value.length < 8 ? 'Hasło musi mieć co najmniej 8 znaków' : '');
          terms?.setCustomValidity(terms.checked ? '' : 'Zaznacz, że masz ukończone 18 lat i akceptujesz Regulamin');
        };
        pass.addEventListener('input', polish); terms?.addEventListener('change', polish); polish();
        $('#auth-form', modal).onsubmit = async (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          const err = $('.form-error', modal);
          if (mode === 'register' && !f.get('terms')) { err.textContent = 'Potwierdź, że masz 18 lat i akceptujesz Regulamin'; err.classList.remove('hidden'); return; }
          try {
            const { user } = await api(`/auth/${mode}`, { username: f.get('username'), password: f.get('password') });
            setUser(user);
            close();
            toast(mode === 'login' ? `Witaj ponownie, ${user.username}!`
              : user.approved ? `Konto założone. Miłej gry, ${user.username}!`
                : 'Konto założone! Czeka na akceptację administratora – wtedy dostaniesz żetony powitalne.', 'ok');
            render();
          } catch (ex) {
            err.textContent = ex.message;
            err.classList.remove('hidden');
          }
        };
      },
    });
  }

  /** Dla gości: to kasyno bez pieniędzy. Pokazywane, dopóki gość go nie zamknie (zapamiętane w przeglądarce). */
  function welcomeModal() {
    openModal({
      title: 'Witaj w Diabełskim Kasynie', hero: true,
      body: `<div class="welcome">
        <p class="welcome-lead">To <b>kasyno bez pieniędzy</b> – prywatna zabawa dla znajomych. Gra się wyłącznie o żetony kalcyjne (ŻK).</p>
        <ul class="welcome-list">
          <li>${I.wallet}<span><b>Nie wpłacasz pieniędzy</b> – żetonów nie da się kupić.</span></li>
          <li>${I.bank}<span><b>Nic nie wypłacasz</b> – żetonów nie da się wymienić na pieniądze ani nagrody.</span></li>
          <li>${I.gift}<span><b>Żetony są darmowe</b> – dostajesz je na start, z bonusów i od administratora.</span></li>
          <li>${I.heart}<span>Graj dla zabawy. Wyniki losuje serwer, a na dłuższą metę kasyno zawsze wygrywa.</span></li>
        </ul>
        <div class="welcome-btns">
          <button class="btn btn-blue btn-lg" data-w="login">Zaloguj się</button>
          ${state.config?.registrationOpen !== false ? '<button class="btn btn-ghost btn-lg" data-w="register">Załóż konto</button>' : ''}
        </div>
        <button class="btn btn-ghost btn-block" data-w="close">Rozumiem, rozejrzę się</button>
      </div>`,
      onMount(modal, close) {
        $$('[data-w]', modal).forEach((b) => (b.onclick = () => {
          close();
          if (b.dataset.w !== 'close') authModal(b.dataset.w);
        }));
      },
      // zamknięcie (krzyżyk, tło, Esc, przyciski) zapamiętujemy – okno nie wraca przy kolejnych wizytach
      onClose() { try { localStorage.setItem('dk.welcome', '1'); } catch { /* brak dostępu – pokaże się znowu */ } },
    });
  }
  /**
   * Podpowiedź „zainstaluj aplikację” na telefonie: na iPhonie instrukcja z Safari
   * (Udostępnij → Dodaj do ekranu początkowego), na Androidzie przycisk instalacji.
   * Nie pokazuje się w już zainstalowanej aplikacji ani po zamknięciu krzyżykiem.
   */
  function installHint() {
    const KEY = 'dk.pwaHint';
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    let dismissed = false;
    try { dismissed = localStorage.getItem(KEY) === '1'; } catch { /* brak dostępu */ }
    if (standalone || dismissed) return;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const share = '<svg viewBox="0 0 24 24" class="pwa-share" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const show = (body, onInstall) => {
      if (document.querySelector('.pwa-hint')) return;
      const el = document.createElement('div');
      el.className = 'pwa-hint';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Zainstaluj aplikację');
      el.innerHTML = `<img src="/icons/apple-touch-icon.png" alt="" width="44" height="44">
        <div class="pwa-txt"><b>Kasyno jako aplikacja</b><span>${body}</span>
        ${onInstall ? '<button class="btn btn-sm btn-gold pwa-install">Zainstaluj</button>' : ''}</div>
        <button class="icon-btn pwa-x" aria-label="Nie pokazuj więcej">${I.close}</button>`;
      const close = (forever) => {
        if (forever) { try { localStorage.setItem(KEY, '1'); } catch { /* brak dostępu */ } }
        el.remove();
      };
      el.querySelector('.pwa-x').addEventListener('click', () => close(true));
      el.querySelector('.pwa-install')?.addEventListener('click', async () => { close(await onInstall()); });
      document.body.appendChild(el);
      // podpowiedź tylko na stronie głównej – po przejściu do gry znika (wróci przy następnym otwarciu)
      window.addEventListener('hashchange', () => close(false), { once: true });
    };
    const onHome = () => ['', '#', '#/'].includes(location.hash);
    if (ios && matchMedia('(max-width: 960px)').matches) {
      if (onHome()) setTimeout(() => { if (onHome()) show(`Stuknij ${share} <b>Udostępnij</b> (w nowym Safari pod <b>⋯</b>), a potem <b>„Dodaj do ekranu początkowego”</b>. Kasyno otworzy się na pełnym ekranie, jak zwykła aplikacja.`); }, 1500);
      return;
    }
    // Android / Chrome: przeglądarka sama zgłasza możliwość instalacji
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      if (!onHome() || !matchMedia('(max-width: 960px)').matches) return;
      show('Dodaj kasyno do ekranu głównego – otworzy się na pełnym ekranie, jak zwykła aplikacja.', async () => {
        e.prompt();
        const r = await e.userChoice.catch(() => null);
        return r?.outcome === 'accepted';
      });
    }, { once: true });
  }

  function maybeWelcome() {
    if (state.user) return;
    try { if (localStorage.getItem('dk.welcome')) return; } catch { /* brak dostępu – pokaż */ }
    welcomeModal();
  }

  function walletModal() {
    if (!state.user) return authModal();
    const u = state.user;
    openModal({
      title: 'Portfel', icon: I.wallet,
      body: `
        <div class="stat" style="background:var(--bg);margin-bottom:12px">
          <div class="k">Twoje saldo</div>
          <div class="v" style="font-size:28px" id="w-bal">${coin()}${fmt(u.balance)} ŻK</div>
        </div>
        ${tokenRows(u)}
        ${bonusRows(u)}
        ${Number(state.config.rakebackPct || 0) > 0 ? '<div id="w-rb"></div>' : ''}
        ${window.Ads?.rewardRow() || ''}
        ${codeForm('w-code')}
        <p class="muted" style="font-size:14px;margin:12px 0 0">${chipsInfo()}</p>`,
      onMount(modal, close) {
        $$('[data-bonus]', modal).forEach((b) => (b.onclick = async () => { await claimBonus(b.dataset.bonus, b); close(); }));
        window.Ads?.bindReward(modal, close);
        wireCodeForm(modal, 'w-code', close);
        rakebackBox($('#w-rb', modal), null, (user) => { const v = $('#w-bal', modal); if (v) v.innerHTML = `${coin()}${fmt(user.balance)} ŻK`; });
      },
    });
  }

  /** Żetony specjalne od admina – ważne tylko w jednej grze (portfel). */
  function tokenRows(u) {
    const list = Object.entries(u.tokens || {}).filter(([, a]) => a > 0);
    if (!list.length) return '';
    return `<div class="stat tok-box" style="background:var(--bg);margin-bottom:12px">
      <div class="k">${I.star}Żetony specjalne <span class="dim">· tylko w wybranej grze</span></div>
      ${list.map(([g, a]) => `<a class="tok-row" href="#/${g}"><span>${esc(gameName(g))}</span><b>${coin()}${fmt(a)}</b><span class="tok-go">Graj ${I.right}</span></a>`).join('')}
      <div class="s">Przy zakładzie w tej grze najpierw używamy żetonów specjalnych. Wygrane trafiają na zwykłe saldo.</div></div>`;
  }
  /** Plakietka w grze: ile żetonów specjalnych gracz ma na tę grę. */
  function tokenPill() {
    const side = $('#view .game-side');
    if (!side) return;
    const a = state.user?.tokens?.[state.route] || 0;
    let el = $('.tok-pill', side);
    if (!a) { if (el) el.outerHTML = ''; return; }
    if (!el) { el = document.createElement('div'); el.className = 'tok-pill'; side.prepend(el); }
    el.innerHTML = `${I.star}<div><b>${coin()}${fmt(a)} ŻK żetonów specjalnych</b><span>Zostaną użyte w pierwszej kolejności. Wygrane idą na zwykłe saldo.</span></div>`;
  }

  const BONUS_NAMES = { hourly: 'Bonus godzinny', daily: 'Bonus dzienny', weekly: 'Bonus tygodniowy', monthly: 'Bonus miesięczny' };
  const BONUS_EVERY = { hourly: 'co godzinę', daily: 'co 24 godziny', weekly: 'co 7 dni', monthly: 'co 30 dni' };
  /** Wiersze bonusów (portfel) – tylko włączone bonusy. */
  /** Skąd biorą się żetony – tylko włączone bonusy. */
  function chipsInfo() {
    const c = state.config || {};
    const on = ['hourly', 'daily', 'weekly', 'monthly'].filter((k) => Number(c[k + 'Bonus'] || 0) > 0)
      .map((k) => ({ hourly: 'co godzinę', daily: 'co dzień', weekly: 'co tydzień', monthly: 'co miesiąc' })[k]);
    const list = on.length > 1 ? on.slice(0, -1).join(', ') + ' i ' + on[on.length - 1] : on[0];
    return (list ? `Darmowe żetony odbierasz ${list} (Promocje / Portfel). ` : '')
      + 'Doładowuje je też administrator strony. Żetonów nie można kupić ani wypłacić.';
  }

  function bonusRows(u) {
    const order = ['hourly', 'daily', 'weekly', 'monthly'];
    const list = Object.entries(u.bonuses || { daily: u.bonus }).filter(([, b]) => b && b.availableAt !== null)
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
    if (!list.length) return '';
    return list.map(([k, b]) => {
      const ready = b.availableAt <= Date.now();
      return `<div class="stat" style="background:var(--bg);margin-bottom:10px;display:flex;align-items:center;gap:12px">
        <div style="flex:1"><div class="k">${BONUS_NAMES[k]} <span class="dim">· ${BONUS_EVERY[k]}</span></div><div style="font-weight:800">${amt(b.amount)} ŻK</div>
        <div class="s">${ready ? 'Gotowy do odebrania!' : 'Następny: ' + dateTime(b.availableAt)}</div></div>
        <button class="btn btn-green" data-bonus="${k}" ${ready && u.approved !== false ? '' : 'disabled'}>${I.gift}Odbierz</button></div>`;
    }).join('') + `<p class="dim" style="font-size:13px;margin:0 0 12px">Twój poziom VIP: <b>${esc(u.vip.level)}</b> – bonusy ×${String(u.vip.bonusMult ?? 1).replace('.', ',')} (bonus godzinny bez mnożnika VIP)${u.prestige ? ` · prestiż ${pzBadge(u.prestige)} – wszystkie bonusy dodatkowo ×${pzX(pzMult(u.prestige))}` : ''}.</p>`;
  }

  /** Formularz „Masz kod?” – w portfelu i w promocjach. */
  const codeForm = (id) => `<form class="code-form" id="${id}">
      <label class="label" for="${id}-in">${I.gift}<span>Masz kod promocyjny?</span></label>
      <div class="code-row"><input class="input" id="${id}-in" placeholder="np. DIABEL666" maxlength="32" autocomplete="off" spellcheck="false">
      <button class="btn btn-blue" type="submit">Użyj kodu</button></div></form>`;
  function wireCodeForm(root, id, after) {
    const f = $('#' + id, root);
    if (!f) return;
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!requireLogin()) return;
      const inp = $('#' + id + '-in', root);
      const code = inp.value.trim();
      if (!code) return inp.focus();
      const btn = $('button', f);
      btn.disabled = true;
      try {
        const r = await api('/codes/redeem', { code });
        setUser(r.user);
        Sound.play('bonus');
        toast(`Kod ${r.code} użyty: +${fmt(r.amount)} ŻK`, 'ok');
        inp.value = '';
        after?.();
      } catch (ex) { toast(ex.message, 'err'); } finally { btn.disabled = false; }
    };
  }

  /** Środek elementu w pikselach okna (zapamiętany przed zamknięciem okna / przerysowaniem karty). */
  const ptOf = (el) => { const r = el?.getBoundingClientRect?.(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
  /** Odebrana kwota: żetony lecą z przycisku do salda (wspólny silnik efektów). */
  const giftCoins = (from, amount) => { if (typeof FX !== 'undefined' && amount > 0) FX.toBalance({ from, amount, n: 8 }); };

  async function claimBonus(kind = 'daily', btn = null) {
    const from = ptOf(btn);
    try {
      const r = await api('/bonus/' + kind, {});
      setUser(r.user);
      giftCoins(from, r.amount);
      Sound.play('bonus');
      toast(`Odebrano ${BONUS_NAMES[kind].toLowerCase()}: ${fmt(r.amount)} ŻK`, 'ok');
      if (state.route === 'promotions') render();
    } catch (e) { toast(e.message, 'err'); }
  }

  function responsibleModal() {
    openModal({
      title: 'Graj odpowiedzialnie', icon: I.heart,
      body: `<p>${BRAND} to prywatna zabawa dla znajomych. Żetony kalcyjne to tylko waluta w grze — nie da się ich kupić ani wypłacić. ${chipsInfo()}</p>
        <ul class="muted" style="padding-left:18px;line-height:1.7">
          <li>Każda gra ma przewagę kasyna — na dłuższą metę kasyno wygrywa.</li>
          <li>Wyniki losuje serwer, nie da się ich przewidzieć.</li>
          <li>Rób przerwy i graj tylko dla przyjemności.</li>
        </ul>
        <p class="muted" style="font-size:14px">Jeśli hazard przestaje być zabawą, porozmawiaj z kimś bliskim lub zadzwoń: Ogólnopolski Telefon Zaufania „Uzależnienia”: 800 199 990.</p>`,
    });
  }

  function passwordModal() {
    openModal({
      title: 'Zmień hasło', icon: I.key,
      body: `<form id="pw-form"><div class="form-error hidden"></div>
        <div class="field"><label>Obecne hasło</label><input class="input" type="password" name="old" autocomplete="current-password" required></div>
        <div class="field"><label>Nowe hasło</label><input class="input" type="password" name="new" autocomplete="new-password" minlength="8" required placeholder="min. 8 znaków"></div>
        <button class="btn btn-blue btn-block" type="submit">Zapisz</button></form>`,
      onMount(modal, close) {
        $('#pw-form', modal).onsubmit = async (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          try {
            await api('/me/password', { oldPassword: f.get('old'), newPassword: f.get('new') });
            toast('Hasło zmienione', 'ok');
            close();
          } catch (ex) { const el = $('.form-error', modal); el.textContent = ex.message; el.classList.remove('hidden'); }
        };
      },
    });
  }

  // ───────────────────────── saldo ─────────────────────────
  // Konto do obliczeń i kwota widoczna na pasku to dwie różne rzeczy.
  const snapshots = new WeakMap();
  let requestNo = 0, viewNo = 0, accountNo = 0;
  let latestUser = null, pendingUser = null;
  const betUser = () => latestUser ?? state.user;

  function currentBalance(user) {
    const next = snapshots.get(user), prev = snapshots.get(betUser());
    if (!next) return user === state.user;
    if (next.account !== accountNo || (state.user && state.user.id !== user.id)) return false;
    if (!prev || prev.account !== accountNo) return true;
    // Równoległe kulki serwer może rozliczyć w innej kolejności niż zostały wysłane.
    if (next.plinko && prev.plinko && user.prestige === betUser().prestige &&
        Number.isFinite(user.wagered) && Number.isFinite(betUser().wagered) && user.wagered !== betUser().wagered)
      return user.wagered > betUser().wagered;
    return next.order >= prev.order;
  }

  function stopBalance() {
    cancelAnimationFrame(balRaf);
    balNow = state.shownBalance = null;
  }
  function resetBalance() {
    accountNo++;
    latestUser = pendingUser = null;
    stopBalance();
  }
  function revealBalance(instant = false) {
    if (pendingUser) setUser(pendingUser, instant);
  }
  function setUser(user, instant = false) {
    if (user === pendingUser && pendingUser) {
      // W międzyczasie mogła dojść nowsza odpowiedź, np. po odebraniu bonusu.
      pendingUser = null;
      user = latestUser;
    } else {
      if (!currentBalance(user)) return;
      latestUser = user;
      if (pendingUser) return;
    }
    const from = balNow ?? state.shownBalance ?? state.user?.balance;
    stopBalance();
    const prevAch = state.user?.ach?.n, prevVip = state.user?.vip?.index;
    state.user = user;
    // awans VIP (ten sam gracz, wyższy poziom) – po chwili, żeby nie zdradzić wyniku przed końcem animacji gry
    if (user?.vip && prevVip != null && Number(user.vip.index) > Number(prevVip) && typeof FX !== 'undefined') {
      const v = user.vip;
      setTimeout(() => FX.vipUp(v), 2200);
    }
    if (user?.ach && prevAch !== undefined && user.ach.n > prevAch && typeof Social !== "undefined") Social.achUnlocked();
    renderChrome();
    if (!instant && user && from != null && from !== user.balance) {
      flashBalance(user.balance > from);
      tweenBalance(from, user.balance);
    }
    tokenPill();
    document.dispatchEvent(new CustomEvent('dk:user'));   // np. ostrzeżenie „To X% Twojego salda” przy polu stawki
  }
  /** Chwilowo pokazuje inne saldo (np. po pobraniu stawki, zanim animacja gry się skończy). */
  function showBalance(cents) {
    if (!pendingUser) return; // spóźniona animacja po rozliczeniu lub zmianie konta
    const from = balNow ?? state.shownBalance ?? state.user?.balance;
    stopBalance();
    state.shownBalance = cents;
    if (from != null && from !== cents) tweenBalance(from, cents);
    else { const el = $('#bal-amount'); if (el) el.textContent = fmt(cents); }
    flashBalance(false);
  }
  /** Saldo w nagłówku „przelicza się” płynnie do nowej wartości (dłużej przy większej zmianie). */
  let balRaf = 0, balNow = null;
  function tweenBalance(from, to) {
    const t0 = performance.now(), dur = Math.min(1500, 650 + 220 * Math.log10(1 + Math.abs(to - from) / 100));
    const paint = (v) => { balNow = v; const el = $('#bal-amount'); if (el) el.textContent = fmt(v); };
    paint(from);
    const step = (ts) => {
      const f = Math.min(1, (ts - t0) / dur), e = 1 - Math.pow(1 - f, 3);
      paint(Math.round(from + (to - from) * e));
      if (f < 1) balRaf = requestAnimationFrame(step); else balNow = null;
    };
    balRaf = requestAnimationFrame(step);
  }
  function flashBalance(up) {
    const el = $('.wallet .bal');
    if (!el) return;
    el.classList.remove('flash-up', 'flash-down');
    void el.offsetWidth;
    el.classList.add(up ? 'flash-up' : 'flash-down');
  }

  function requireLogin() {
    if (state.user) return true;
    authModal('login');
    return false;
  }

  async function logout() {
    try { await api('/auth/logout', {}); } catch { /* ignoruj */ }
    resetBalance();
    state.user = null;
    location.hash = '#/';
    renderChrome();
    render();
  }

  // ───────────────────────── gry (lista) ─────────────────────────
  // Grafiki kafelków. Części mają klasy (np. rl-wheel, mn-cov) – po najechaniu na kafelek CSS je animuje.
  function wheelArt() {
    const n = 18, r = 46, cx = 50, cy = 50;
    let paths = '';
    for (let i = 0; i < n; i++) {
      const a1 = (i / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2;
      const p = (a, rr) => `${cx + Math.sin(a) * rr},${cy - Math.cos(a) * rr}`;
      const fill = i === 0 ? '#13a05a' : i % 2 ? '#1b1b22' : '#e3264f';
      paths += `<path d="M${p(a1, 30)} L${p(a1, r)} A${r} ${r} 0 0 1 ${p(a2, r)} L${p(a2, 30)} A30 30 0 0 0 ${p(a1, 30)}z" fill="${fill}"/>`;
    }
    return `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="49" fill="#5a2a12"/><g class="rl-wheel">${paths}
      <circle cx="50" cy="50" r="30" fill="#7a3c1a"/><circle cx="50" cy="50" r="22" fill="#c9a24b"/>
      <circle cx="50" cy="50" r="8" fill="#f3d27a"/><path d="M50 28v44M28 50h44" stroke="#f3d27a" stroke-width="3"/></g>
      <circle class="rl-ball" cx="${50 + Math.sin(0.6) * 38}" cy="${50 - Math.cos(0.6) * 38}" r="4" fill="#fff"/></svg>`;
  }
  function cardsArt() {
    const card = (cls, x, y, rot, rank, suit, color) => `<g transform="translate(${x} ${y}) rotate(${rot})"><g class="${cls}">
      <rect x="-20" y="-28" width="40" height="56" rx="4" fill="#fff" stroke="#0002"/>
      <text x="-14" y="-14" font-size="11" font-weight="800" fill="${color}" font-family="Arial">${rank}</text>
      <text x="0" y="9" font-size="24" text-anchor="middle" fill="${color}">${suit}</text></g></g>`;
    return `<svg viewBox="0 0 100 90">${card('bj-c1', 38, 48, -14, 'A', '♠', '#111')}${card('bj-c2', 62, 46, 12, 'K', '♥', '#d9223f')}
      <circle class="bj-chip" cx="50" cy="82" r="7" fill="#f6c544" stroke="#8a5a00" stroke-width="2" stroke-dasharray="3 2"/></svg>`;
  }
  function bacArt() {
    const card = (x, y, rot, rank, suit, color) => `<g transform="translate(${x} ${y}) rotate(${rot})">
      <rect x="-17" y="-24" width="34" height="48" rx="4" fill="#fff" stroke="#0002"/>
      <text x="-12" y="-11" font-size="10" font-weight="800" fill="${color}" font-family="Arial">${rank}</text>
      <text x="0" y="9" font-size="20" text-anchor="middle" fill="${color}">${suit}</text></g>`;
    return `<svg viewBox="0 0 100 90"><rect x="6" y="58" width="40" height="22" rx="6" fill="#1f6fd6" stroke="#fff8" stroke-width="2"/>
      <rect x="54" y="58" width="40" height="22" rx="6" fill="#d1153a" stroke="#fff8" stroke-width="2"/>
      <text x="26" y="74" font-size="13" font-weight="800" text-anchor="middle" fill="#fff" font-family="Arial">G</text>
      <text x="74" y="74" font-size="13" font-weight="800" text-anchor="middle" fill="#fff" font-family="Arial">B</text>
      ${card(30, 30, -10, '9', '♦', '#d9223f')}${card(70, 30, 10, 'K', '♠', '#111')}</svg>`;
  }
  function slotsArt() {
    return `<svg viewBox="0 0 100 100">
      <text class="sl-7" x="50" y="74" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="76" fill="#e0112b" stroke="#6b0010" stroke-width="3">7</text>
      <g transform="translate(18 18)"><g class="sl-ch"><path d="M10 0 Q14 8 6 16 M10 0 Q12 10 18 15" stroke="#1d7a2b" stroke-width="2.5" fill="none"/>
      <circle cx="6" cy="20" r="7" fill="#d4062a"/><circle cx="18" cy="19" r="7" fill="#e8173a"/><circle cx="4" cy="18" r="2" fill="#fff9"/></g></g>
      <path class="sl-st" d="M76 20l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="#fff6b0" stroke="#d48a00" stroke-width="1.5"/></svg>`;
  }
  function diceArt() {
    const die = (cls, x, y, rot, pips) => `<g transform="translate(${x} ${y}) rotate(${rot})"><g class="${cls}">
      <rect x="-18" y="-18" width="36" height="36" rx="7" fill="#fff" stroke="#0003"/>
      ${pips.map(([px, py]) => `<circle cx="${px}" cy="${py}" r="3.6" fill="#2a3fd1"/>`).join('')}</g></g>`;
    return `<svg viewBox="0 0 100 100">${die('dc-1', 36, 58, -16, [[-9, -9], [0, 0], [9, 9]])}${die('dc-2', 66, 38, 14, [[-9, -9], [9, -9], [-9, 9], [9, 9], [0, 0]])}</svg>`;
  }

  function nvpArt() {
    const guy = (cls, x, suit, hat) => `<g transform="translate(${x} 50)"><g class="${cls}"><circle cx="0" cy="-6" r="15" fill="#f1b48c" stroke="#3a2a1a" stroke-width="2"/>${hat}
      <circle cx="-5" cy="-4" r="2" fill="#111"/><circle cx="5" cy="-4" r="2" fill="#111"/><path d="M-6 -10l4 1.5M6 -10l-4 1.5" stroke="#111" stroke-width="2" stroke-linecap="round"/>
      <path d="M-5 5q5-3 10 0" stroke="#5a1b10" stroke-width="2" fill="none"/><path d="M-12 12h24l6 26h-36z" fill="${suit}" stroke="#111" stroke-width="2"/>${cls === 'nv-l' ? '<path d="M-9 12H9L0 30Z" fill="#196495"/>' : ''}${cls === 'nv-r' ? [-1,1].map(sign => `<g transform="translate(${sign*14} 14) scale(${sign} 1)" stroke="#50101b" stroke-width="1.5">
        <rect x="-5" y="4" width="10" height="7" rx="2" fill="#dd1631"/><path d="M-5 7H5" stroke="#fff4e0" stroke-width="2"/>
        <rect x="-7" y="-8" width="14" height="14" rx="6" fill="#eb243a"/><ellipse cx="-5" cy="1" rx="3" ry="4" fill="#d22035"/>
        <path d="M-2-5h5" stroke="#ffb5a6"/></g>`).join('') : ''}</g></g>`;
    return `<svg viewBox="0 0 100 100">
      ${guy('nv-l', 26, '#a2314a', '<path d="M-16 -12Q-15-33-4-33Q14-32 16-12Z" fill="#222531" stroke="#131520" stroke-width="1.5"/><path d="M-15-16h30" stroke="#aaa298" stroke-width="2"/>')}
      ${guy('nv-r', 74, '#506592', '<path d="M-16 -12q0-17 16-17t16 17z" fill="#444450" stroke="#151521" stroke-width="1.5"/><rect x="-17" y="-17" width="34" height="6" rx="2" fill="#545360"/><path d="M-6 2q6-5 12 0" fill="none" stroke="#b6aeaa" stroke-width="2"/>')}
      <text class="nv-vs" x="50" y="62" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="14" fill="#fff" stroke="#1a0a10" stroke-width=".8">VS</text></svg>`;
  }

  function zuleArt() {
    const burst = (cx, cy, r, c) => `<polygon points="${Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2, rr = i % 2 ? r * 0.62 : r; return `${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr}`; }).join(' ')}" fill="${c}" stroke="#1a0a10" stroke-width="2"/>`;
    return `<svg viewBox="0 0 100 100"><g class="zl-burst">${burst(50, 44, 30, '#ffd23d')}
      <text x="50" y="50" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="17" fill="#d4142e" stroke="#1a0a10" stroke-width=".6">BUM!</text></g>
      <g class="zl-l"><g stroke="#1a0a10" stroke-width="2.5"><rect x="8" y="64" width="34" height="22" rx="9" fill="#f1b48c"/><rect x="0" y="68" width="12" height="14" fill="#c8202f"/></g>
        <path d="M20 66v18M30 66v18" stroke="#b5764f" stroke-width="2"/></g>
      <g class="zl-r"><g stroke="#1a0a10" stroke-width="2.5"><rect x="58" y="64" width="34" height="22" rx="9" fill="#f1b48c"/><rect x="88" y="68" width="12" height="14" fill="#1f5fd1"/></g>
        <path d="M70 66v18M80 66v18" stroke="#b5764f" stroke-width="2"/></g></svg>`;
  }

  /** Ustawka 3D: dwie ekipy na podwyższeniu widzianym z ukosa. */
  function fightArt() {
    const man = (x, y, dir, shirt, band) => `<g stroke="#1a0a10" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
      <path d="M${x - 2.5} ${y}l${-2 * dir} 13M${x + 2.5} ${y}l${3 * dir} 13" stroke="#1d2433" stroke-width="5.5"/>
      <path d="M${x + 3 * dir} ${y - 13}l${11 * dir} -2" stroke="#1a0a10" stroke-width="6.4"/><path d="M${x + 3 * dir} ${y - 13}l${11 * dir} -2" stroke="#f1b48c" stroke-width="4"/>
      <rect x="${x - 6}" y="${y - 17}" width="12" height="19" rx="4" fill="${shirt}"/><path d="M${x - 5.2} ${y - 8}h10.4" stroke="${band}" stroke-width="4" stroke-linecap="butt"/>
      <circle cx="${x}" cy="${y - 22}" r="5.6" fill="#f1b48c"/><path d="M${x - 5.4} ${y - 23.5}a5.5 5.5 0 0 1 10.8 0z" fill="${shirt}"/></g>`;
    const star = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 6 : 11; return `${50 + Math.cos(a) * r},${34 + Math.sin(a) * r}`; }).join(' ');
    return `<svg viewBox="0 13 100 100"><path d="M2 66l48 21 48-21v7L50 95 2 73z" fill="#5a1022"/><path d="M50 45l48 21-48 21L2 66z" fill="#8f7a63" stroke="#ffd54a" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M50 45v42M26 55.5l48 21M74 55.5l-48 21" stroke="#0003" stroke-width="1.2"/>
      <g class="zl-l">${man(17, 53, 1, '#c8173d', '#fff')}${man(33, 62, 1, '#c8173d', '#fff')}</g>
      <g class="zl-r">${man(83, 53, -1, '#fff', '#c8173d')}${man(67, 62, -1, '#fff', '#c8173d')}</g>
      <g class="zl-burst"><polygon points="${star}" fill="#ffd23d" stroke="#1a0a10" stroke-width="1.6"/></g></svg>`;
  }

  function forgeArt() {
    return `<svg viewBox="0 0 100 100"><defs><linearGradient id="fa-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6a7488"/><stop offset="1" stop-color="#1e2230"/></linearGradient>
      <radialGradient id="fa-g" cx=".5" cy=".5"><stop offset="0" stop-color="#ffe17a"/><stop offset=".5" stop-color="#ff6a1a"/><stop offset="1" stop-color="#ff6a1a" stop-opacity="0"/></radialGradient></defs>
      <ellipse class="kz-glow" cx="50" cy="56" rx="34" ry="14" fill="url(#fa-g)"/>
      <path d="M14 52h62q10 0 14-8v10q-6 10-20 10H62l6 18H32l6-18H24q-10 0-10-12z" fill="url(#fa-a)" stroke="#0e1018" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="40" cy="46" r="8" fill="#f5c02a" stroke="#6a4204" stroke-width="2"/><circle cx="56" cy="44" r="7" fill="#f5c02a" stroke="#6a4204" stroke-width="2"/>
      <g class="kz-hammer"><g transform="rotate(-30 70 24)"><rect x="66" y="14" width="7" height="36" rx="3" fill="#8a4a20" stroke="#2a1206" stroke-width="2"/>
      <rect x="54" y="6" width="32" height="14" rx="3" fill="#c8d0dc" stroke="#1a1e28" stroke-width="2.5"/></g></g>
      <path class="kz-spark" d="M48 34l-4-8M56 32l2-9M62 36l7-6M40 36l-8-4" stroke="#ffd23d" stroke-width="2.5" stroke-linecap="round"/></svg>`;
  }

  function crossArt() {
    // ulica w zaokrąglonym „okienku” (bez kwadratowego tła, żeby nie zasłaniać logo kafelka)
    const lane = (x, last) => `<rect x="${x}" y="8" width="17" height="76" fill="#1d2029"/>${last ? '' : `<path d="M${x + 17} 8v76" stroke="#ffffff38" stroke-width="1.4" stroke-dasharray="6 5"/>`}`;
    return `<svg viewBox="0 0 100 100"><rect x="9" y="8" width="82" height="76" rx="14" fill="#3a2f36" stroke="#00000055" stroke-width="1.5"/>
      <svg x="9" y="8" width="82" height="76" viewBox="9 8 82 76">${lane(24)}${lane(41)}${lane(58, true)}
      <path d="M24 8v76M75 8v76" stroke="#5a4650" stroke-width="2"/>
      <g class="cxa-car"><rect x="60.5" y="10" width="13" height="22" rx="4" fill="#d1153a" stroke="#6a0a1c" stroke-width="1.5"/><ellipse cx="64" cy="30" rx="2" ry="1.4" fill="#fff6b0"/><ellipse cx="70" cy="30" rx="2" ry="1.4" fill="#fff6b0"/>
        <path d="M62.5 10q2-5 4.5-3q2-4 4.5 3z" fill="#ff7a1a"/></g>
      <ellipse cx="32.5" cy="62" rx="6.5" ry="3.8" fill="#3a3f4c"/><ellipse cx="49.5" cy="62" rx="6.5" ry="3.8" fill="#3a3f4c"/>
      <rect x="25.5" y="70" width="14" height="7" rx="3.5" fill="#f6c544"/><rect x="42.5" y="70" width="14" height="7" rx="3.5" fill="#3b4256"/>
      <g transform="translate(-5 -2)"><g class="cxa-goat"><ellipse cx="27" cy="54" rx="9" ry="6" fill="#ece6da" stroke="#3a2a2a" stroke-width="1.4"/>
        <path d="M33 47q3-3 6-2q3 1 2 6l-2 4q-3 1-5-2z" fill="#f3eee4" stroke="#3a2a2a" stroke-width="1.4"/>
        <path d="M34 46q-1-6 3-8q-1 4 1 6zM38 45q1-6 5-7q-2 4-2 7z" fill="#b3122e"/><circle cx="37.5" cy="49" r="1" fill="#2a1014"/>
        <path d="M22 59v5M26 60v5M30 60v5M33 59v5" stroke="#3a2a2a" stroke-width="2" stroke-linecap="round"/></g></g></svg></svg>`;
  }

  function drillArt() {
    const d = (x, c, s) => `<g transform="translate(${x} 0)"><g class="${s}"><rect x="-9" y="18" width="18" height="18" rx="5" fill="#c8d0dc" stroke="#141820" stroke-width="2"/>
      <circle cy="27" r="5" fill="${c}"/><rect x="-11" y="36" width="22" height="5" rx="2" fill="#3a4252"/>
      <path class="dra-bit" d="M-10 42h20L1 68h-2z" fill="#ff7a2a" stroke="#141820" stroke-width="2" stroke-linejoin="round"/></g></g>`;
    return `<svg viewBox="0 0 100 100"><path d="M0 74h100v26H0z" fill="#3a2420"/><path d="M0 74h100" stroke="#ff6a1a" stroke-width="2" opacity=".6"/>
      ${d(22, '#ff5a2a', 'dra-down')}${d(50, '#f6c544', 'dra-down')}${d(78, '#8a5cff', 'dra-down')}
      <rect x="34" y="4" width="32" height="11" rx="5.5" fill="#f6c544"/><text x="50" y="12.5" text-anchor="middle" font-family="system-ui" font-weight="800" font-size="8" fill="#2a1600">2,00×</text></svg>`;
  }

  function plinkoArt() {
    let pegs = '';
    for (let r = 0; r < 6; r++) for (let j = 0; j < r + 3; j++) pegs += `<circle cx="${50 + (j - (r + 2) / 2) * 11}" cy="${22 + r * 10}" r="1.9" fill="#fff"/>`;
    const cols = ['#ffd54a', '#ff9f1c', '#ff5a3c', '#d6143a', '#ff5a3c', '#ff9f1c', '#ffd54a'];
    const slots = cols.map((c, k) => `<rect${k === 3 ? ' class="pk-hit"' : ''} x="${50 + (k - 3) * 11 - 4.7}" y="83" width="9.4" height="8" rx="2" fill="${c}"/>`).join('');
    return `<svg viewBox="0 0 100 100">${pegs}${slots}<g class="pk-ball"><g class="pk-in">
      <path d="M61 30c-2-4-1-7 0-9 0 3 2 5 4 6zM71 30c2-4 1-7 0-9 0 3-2 5-4 6z" fill="#ffd54a"/>
      <circle cx="66" cy="36" r="7.5" fill="#ff2d4a" stroke="#fff" stroke-width="2"/>
      <path d="M62.5 35l2 1.2M69.5 35l-2 1.2M63.5 39q2.5 2 5 0" stroke="#2a0a14" stroke-width="1.5" fill="none" stroke-linecap="round"/></g></g></svg>`;
  }

  /** Kafelek wyścigu: księżyc, lawa i szkielet konia w galopie. */
  function raceArt() {
    const bone = '#f3e6cf';
    return `<svg viewBox="0 0 100 100">
      <circle cx="76" cy="20" r="11" fill="#ff5a3c" opacity=".85"/><circle cx="72" cy="17" r="11" fill="#ffffff10"/>
      <path d="M0 84 Q25 78 50 84 T100 82 V100 H0z" fill="#ff7a1a" opacity=".55"/><path d="M0 90 Q30 86 60 91 T100 89 V100 H0z" fill="#ffd54a" opacity=".45"/>
      <g stroke="${bone}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <path d="M24 46 Q40 40 58 43"/><path d="M30 45 V54 M36 43 V55 M42 42 V55 M48 42 V54 M53 43 V52"/>
        <path d="M58 43 Q62 33 63 22"/><path d="M60 39 L64 37 M61.5 33 L65 31.5 M62.5 27 L66 26"/>
        <path d="M24 46 L18 52 L10 54 L6 58"/><path d="M26 48 L28 60 L24 70 L26 78"/>
        <path d="M57 45 L66 52 L74 50 L78 54"/><path d="M55 46 L57 60 L54 70 L56 78"/>
        <path d="M24 46 Q15 44 12 36"/>
      </g>
      <path d="M61 19 Q67 16 72 20 L83 30 Q84 34 80 34 L70 30 Q64 28 61 24z" fill="${bone}"/>
      <circle cx="68.5" cy="22.5" r="1.7" fill="#ff3b1a"/><path d="M73 29 L80 31.5" stroke="#5a1a14" stroke-width="1.2"/>
      <path d="M62 17 Q58 26 60 40 Q55 30 57 20 Q58 15 62 17z" fill="#ff7a1a"/><path d="M12 36 Q7 28 11 22 Q12 30 17 33z" fill="#ff7a1a"/>
    </svg>`;
  }

  function crashArt() {
    const curve = 'M12 86 C40 84 58 72 70 50 C76 38 80 28 84 18';
    return `<svg viewBox="0 0 100 100">
      <path d="M10 88 L10 14 M10 88 L92 88" stroke="#ffffff55" stroke-width="2"/>
      <path class="cr-fill" d="${curve} L84 86 Z" fill="#ffd54a33"/>
      <path class="cr-line" pathLength="100" d="${curve}" stroke="#ffd54a" stroke-width="5" fill="none" stroke-linecap="round"/>
      <g class="cr-dev"><g class="cr-dev-in">
      <path d="M78 6 C75 1 76 -2 77 -3 C78 1 80 3 82 4z M90 6 C93 1 92 -2 91 -3 C90 1 88 3 86 4z" fill="#ff3b55" transform="translate(0 8)"/>
      <circle cx="84" cy="20" r="8" fill="#ff3b55" stroke="#fff" stroke-width="2"/>
      <path d="M80 19 l2 1.5 M88 19 l-2 1.5 M81 23 q3 2.5 6 0" stroke="#140d1e" stroke-width="1.6" fill="none" stroke-linecap="round"/></g></g></svg>`;
  }

  function stockArt() {
    // kurs skacze w górę i w dół: kupno (żółta kropka) i sprzedaż wyżej (zielona)
    const pts = '10,62 15,55 20,66 25,58 30,70 35,61 40,52 45,60 50,46 55,54 60,40 65,49 70,36 75,44 80,30 85,38 90,26';
    const candles = [[15, 52, 64], [30, 58, 72], [45, 48, 62], [60, 38, 52], [75, 34, 46]]
      .map(([x, y1, y2], i) => `<rect x="${x - 2.5}" y="${y1}" width="5" height="${y2 - y1}" rx="1" fill="${i % 2 ? '#ff5a78' : '#3ddc84'}" opacity=".28"/>`).join('');
    return `<svg viewBox="0 0 100 100">
      <path d="M8 90 L8 12 M8 90 L94 90" stroke="#ffffff55" stroke-width="2"/>
      <path class="st-buy-l" d="M8 70 H94" stroke="#ffd54a" stroke-width="1.5" stroke-dasharray="3 3"/>${candles}
      <polyline class="st-line" pathLength="100" points="${pts}" fill="none" stroke="#3ddc84" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
      <circle class="st-buy" cx="30" cy="70" r="4.5" fill="#ffd54a" stroke="#0b2a3a" stroke-width="1.5"/>
      <g class="st-sell"><circle cx="90" cy="26" r="5.5" fill="#3ddc84" stroke="#0b2a3a" stroke-width="1.5"/>
      <text x="14" y="22" font-size="12" font-weight="800" fill="#3ddc84" font-family="Rubik, Arial">+31%</text></g></svg>`;
  }

  function minesArt() {
    // d = opóźnienie odkrycia (s); pola bez zawartości zostają zakryte
    const cell = (x, y, inner = '', d = 0, boom = false) => `<g transform="translate(${x} ${y})"><rect width="26" height="26" rx="5" fill="#0d3a43" stroke="#0007"/>${inner
      ? `${boom ? '<circle class="mn-boom" cx="13" cy="13" r="13" fill="#ff7a1a"/>' : ''}<g class="mn-in" style="--d:${d}s">${inner}</g><rect class="mn-cov" style="--d:${d}s" width="26" height="26" rx="5" fill="#0d3a43" stroke="#0007"/>`
      : ''}</g>`;
    const gem = '<path d="M7 7h12l5 6-11 10L2 13z" fill="#ff3b63"/><path d="M2 13h22L13 23z" fill="#c8123d"/>';
    const bomb = '<circle cx="12" cy="15" r="7" fill="#1b1b22"/><path d="M16 9c2-3 5-3 6-1" stroke="#d6b05a" stroke-width="2" fill="none"/><circle cx="22" cy="8" r="2.5" fill="#ff9f1a"/>';
    return `<svg viewBox="0 0 100 100">${cell(7, 7)}${cell(37, 7, gem, 0.15)}${cell(67, 7)}${cell(7, 37, gem, 0.45)}${cell(37, 37, bomb, 1.4, true)}${cell(67, 37, gem, 0.75)}${cell(7, 67)}${cell(37, 67, gem, 1.05)}${cell(67, 67)}</svg>`;
  }
  function towerArt() {
    // złote pola: [rząd, kolumna, opóźnienie]; dwa najwyższe pojawiają się dopiero w animacji
    const lit = [[0, 2, 0.1], [1, 0, 0.4], [2, 1, 0.7], [3, 2, 1.0], [4, 1, 1.3]];
    let rows = '';
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) rows += `<rect x="${24 + c * 18}" y="${86 - r * 14}" width="15" height="11" rx="2" fill="#2a1250" stroke="#0006"/>`;
    const gold = lit.map(([r, c, d], i) => `<rect class="tw-g${i > 2 ? ' tw-x' : ''}" style="--d:${d}s" x="${24 + c * 18}" y="${86 - r * 14}" width="15" height="11" rx="2" fill="#f6c544" stroke="#0006"/>`).join('');
    return `<svg viewBox="0 0 100 100"><rect x="20" y="20" width="60" height="80" rx="4" fill="#4c1d95" stroke="#1e0b3d" stroke-width="2"/>${rows}${gold}
      <g class="tw-dev"><path d="M38 14C34 9 34 4 36 1c1 5 4 7 7 8zM62 14c4-5 4-10 2-13-1 5-4 7-7 8z" fill="#ff3b55"/>
      <circle cx="50" cy="16" r="12" fill="#d1153a" stroke="#fff" stroke-width="2"/>
      <path d="M44 14l3 1.5M56 14l-3 1.5M45 20q5 4 10 0" stroke="#2a0a14" stroke-width="2" fill="none" stroke-linecap="round"/></g></svg>`;
  }

  function pushArt() {
    const c = (cls, x, y) => `<g class="${cls}"><ellipse cx="${x}" cy="${y + 3}" rx="13" ry="5" fill="#8a5a10"/><ellipse cx="${x}" cy="${y}" rx="13" ry="5" fill="#ffd54a" stroke="#a8731a" stroke-width="1.5"/></g>`;
    return `<svg viewBox="0 0 100 100"><path d="M10 40h80l8 40H2z" fill="#0004"/><rect x="14" y="28" width="72" height="14" rx="3" fill="#c8173d" stroke="#ffd54a" stroke-width="2"/>
      ${c('', 30, 56)}${c('', 62, 52)}${c('', 46, 66)}${c('cp-a1', 72, 72)}${c('cp-a2', 26, 76)}${c('cp-a3', 50, 12)}</svg>`;
  }

  /** Dwie karty z żetonem – kafelek Poker Spina i ekran startowy tej gry. */
  function spinArt() {
    return `<svg viewBox="0 0 100 100">
      <g transform="translate(36 46) rotate(-16)"><g class="spa-c1"><rect x="-17" y="-24" width="34" height="48" rx="4" fill="#fff" stroke="#0002"/>
        <text x="-12" y="-11" font-size="10" font-weight="800" fill="#111" font-family="Arial">A</text><text x="0" y="9" font-size="20" text-anchor="middle" fill="#111">♣</text></g></g>
      <g transform="translate(60 42) rotate(12)"><g class="spa-c2"><rect x="-17" y="-24" width="34" height="48" rx="4" fill="#fff" stroke="#0002"/>
        <text x="-12" y="-11" font-size="10" font-weight="800" fill="#d9223f" font-family="Arial">A</text><text x="0" y="9" font-size="20" text-anchor="middle" fill="#d9223f">♦</text></g></g>
      <g transform="translate(66 76)"><g class="spa-chip"><circle r="15" fill="#ffd23d" stroke="#8a5a00" stroke-width="2.5"/>
        <circle r="10.5" fill="none" stroke="#8a5a00" stroke-width="1.5" stroke-dasharray="4 3"/>
        <text y="4.5" font-size="11" font-weight="900" text-anchor="middle" fill="#6a3a00" font-family="Arial">×10</text></g></g></svg>`;
  }

  const GAMES = [
    { id: 'crash', name: 'Crash', sub: 'Na żywo · z innymi', cat: 'random', bg: 'linear-gradient(165deg,#ff4d6d 0%,#b5179e 55%,#4a0a5e 100%)', art: crashArt, icon: 'rocket' },
    { id: 'stock', name: 'Giełda', sub: 'Na żywo · z innymi', cat: 'random', bg: 'linear-gradient(165deg,#22c55e 0%,#0f766e 50%,#0b2a3a 100%)', art: stockArt, icon: 'chart' },
    { id: 'stock24', name: 'Giełda 24/7', sub: '8 spółek · gra na spadek', cat: 'random', bg: 'linear-gradient(165deg,#38bdf8 0%,#1d4ed8 50%,#0b1a3a 100%)', art: stockArt, icon: 'pulse' },
    { id: 'mines', name: 'Miny', sub: 'Kryształy i bomby', cat: 'random', bg: 'linear-gradient(165deg,#2ec4b6 0%,#13808a 55%,#0b3f4e 100%)', art: minesArt, icon: 'bomb' },
    { id: 'tower', name: 'Wieża', sub: 'Diabelska wspinaczka', cat: 'random', bg: 'linear-gradient(165deg,#a78bfa 0%,#6d28d9 55%,#2e1065 100%)', art: towerArt, icon: 'tower' },
    { id: 'race', name: 'Piekielny Wyścig', sub: 'Na żywo · konie', cat: 'random', bg: '', art: raceArt, icon: 'horse' },
    { id: 'live_roulette', name: 'Ruletka Live', sub: 'Na żywo · z innymi', cat: 'table', bg: 'linear-gradient(165deg,#ff8a3d 0%,#e0234e 50%,#6b0d3a 100%)', art: wheelArt, icon: 'rlive' },
    { id: 'roulette', name: 'Ruletka', sub: 'Solo · europejska', cat: 'table', bg: 'linear-gradient(165deg,#ff5a78 0%,#d61c45 55%,#9c0d2f 100%)', art: wheelArt, icon: 'roulette' },
    { id: 'live_blackjack', name: 'Blackjack Live', sub: 'Stół dla 5 graczy', cat: 'table', bg: 'linear-gradient(165deg,#3ee0c0 0%,#0f8f6b 50%,#063d35 100%)', art: cardsArt, icon: 'cards' },
    { id: 'spin', name: 'Poker Spin', sub: 'Turniej · mnożnik puli', cat: 'table', bg: 'linear-gradient(165deg,#ffcf4a 0%,#e0234e 48%,#2a0b3a 100%)', art: spinArt, icon: 'poker' },
    { id: 'baccarat', name: 'Baccarat', sub: 'Wspólny but · 8 talii', cat: 'table', bg: '', art: bacArt, icon: 'cards' },
    { id: 'blackjack', name: 'Blackjack', sub: 'Solo · 3 do 2', cat: 'table', bg: 'linear-gradient(165deg,#2fd08a 0%,#119a5f 55%,#0a6a41 100%)', art: cardsArt, icon: 'spade' },
    { id: 'slots', name: 'Siódemki', sub: 'Automat', cat: 'slots', bg: 'linear-gradient(165deg,#ffd54a 0%,#ffa20a 55%,#e46f00 100%)', art: slotsArt, icon: 'slots' },
    { id: 'nvp', name: 'Drezdenko kontra Chybice', sub: 'Automat · bitka', cat: 'slots', bg: 'linear-gradient(120deg,#2f8a4a 0%,#6a5a2a 50%,#d9731f 100%)', art: nvpArt, icon: 'star' },
    { id: 'zule', name: 'Ustawka', sub: 'Automat · kaskady', cat: 'slots', bg: 'linear-gradient(165deg,#ffb23d 0%,#d4142e 50%,#3a0a1e 100%)', art: zuleArt, icon: 'burst' },
    { id: 'forge', name: 'Kuźnia', sub: 'Automat · skupiska', cat: 'slots', bg: 'linear-gradient(165deg,#ff9a3d 0%,#b5122e 48%,#1c0a14 100%)', art: forgeArt, icon: 'hammer' },
    { id: 'coinpush', name: 'Coin Pusher', sub: 'Spychacz · jackpot', cat: 'slots', bg: 'linear-gradient(165deg,#ffcf4a 0%,#e0234e 52%,#3a0a1e 100%)', art: pushArt, icon: 'bank' },
    { id: 'plinko', name: 'Plinko', sub: 'Kulka i kołki', cat: 'random', bg: 'linear-gradient(165deg,#ff7a45 0%,#d81b60 52%,#3d0a4f 100%)', art: plinkoArt, icon: 'plinko' },
    { id: 'cross', name: 'Przeprawa', sub: 'Przejdź przez ulicę', cat: 'random', bg: 'linear-gradient(165deg,#ff8a3d 0%,#c2185b 52%,#2a0b3a 100%)', art: crossArt, icon: 'road' },
    { id: 'drill', name: 'Wiertła', sub: 'Cel i szansa', cat: 'random', bg: 'linear-gradient(165deg,#f6c544 0%,#d9431f 50%,#3a1020 100%)', art: drillArt, icon: 'drill' },
    { id: 'dice', name: 'Kości', sub: 'Poniżej / Powyżej', cat: 'random', bg: 'linear-gradient(165deg,#5f9bff 0%,#3a5cf0 55%,#2633b8 100%)', art: diceArt, icon: 'dice' },
    { id: 'ustawka3d', name: 'Ustawka 3D', sub: 'Bałuty / Widzew', cat: 'random', bg: '', art: fightArt, icon: 'fight' },
  ];
  // Kolor kafelka według rodzaju gry (zamiast osobnego koloru dla każdej): na żywo – wino, stołowe – sukno,
  // automaty – złoto i żar, szybkie gry z mnożnikiem – piekielny fiolet.
  const KIND_BG = {
    live: 'linear-gradient(165deg,#ff4a5e 0%,#c0142f 48%,#3a0712 100%)',
    table: 'linear-gradient(165deg,#34c483 0%,#0f6e47 52%,#06281b 100%)',
    slots: 'linear-gradient(165deg,#ffd257 0%,#e2780f 50%,#4a1a04 100%)',
    quick: 'linear-gradient(165deg,#b06cff 0%,#6a1fb8 50%,#200a3c 100%)',
  };
  const KIND_OF = { crash: 'live', stock: 'live', stock24: 'live', live_roulette: 'live', race: 'live', live_blackjack: 'live', spin: 'live',
    roulette: 'table', blackjack: 'table', baccarat: 'table', slots: 'slots', nvp: 'slots', zule: 'slots', forge: 'slots', coinpush: 'slots' };
  GAMES.forEach((g) => { g.kind = KIND_OF[g.id] || 'quick'; g.bg = KIND_BG[g.kind]; });
  const gameName = (id) => GAMES.find((g) => g.id === id)?.name ?? id;
  /** Linijka pod kafelkiem: liczba graczy tylko gdy ktoś grał; w grach na żywo – ostatni wynik. */
  function tileMeta(g) {
    const L = state.lobby, players = L?.perGame?.[g.id]?.players ?? 0;
    if (players >= 3) return `<i class="dot"></i><b>${players}</b> graczy dziś`;   // przy 1–2 graczach licznik bardziej zniechęca niż zachęca
    if (g.id === 'crash' && L?.lastCrashes?.length) return `Ostatnio <b>×${Number(L.lastCrashes[0]).toFixed(2).replace('.', ',')}</b>`;
    if (g.id === 'roulette' && L?.lastNumbers?.length) return `Ostatni numer ${numChip(L.lastNumbers[0])}`;
    return '';
  }
  /** Gra, której baza jeszcze nie zna: bez kafelka, menu i adresu, żeby strona działała także przed zmianą bazy. */
  const gameHidden = (id) => id === 'ustawka3d' && !state.config?.gameLimits?.[id];
  const shownGames = () => GAMES.filter((g) => !gameHidden(g.id));
  const gameOff = (id) => (state.config?.disabledGames || []).includes(id);
  /** Ranking, profile i czat widzą tylko zalogowani (i zaakceptowani) gracze. Zwraca HTML zasłony albo ''. */
  function loginWall(what) {
    const u = state.user;
    if (u && u.approved !== false) return '';
    return `<div class="card login-wall">${I.lock || I.shield}<h3>${u ? `${what} – dostępne po akceptacji konta` : `Zaloguj się, aby zobaczyć ${what.toLowerCase()}`}</h3>
      <p class="muted">${u ? 'Administrator musi jeszcze zaakceptować Twoje konto.' : 'Kasyno jest tylko dla znajomych – nicki, salda i wyniki graczy widać po zalogowaniu.'}</p>
      ${u ? '' : '<div class="lw-btns"><button class="btn btn-blue btn-lg" data-auth="login">Zaloguj się</button><button class="btn btn-ghost btn-lg" data-auth="register">Załóż konto</button></div>'}</div>`;
  }
  // przyciski logowania / odświeżania bez wbudowanych onclick (blokuje je zabezpieczenie CSP)
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-auth]');
    if (a) { e.preventDefault(); authModal(a.dataset.auth); return; }
    if (e.target.closest('[data-reload]')) location.reload();
  });

  function gameTile(g) {
    const off = gameOff(g.id);
    return `<a class="tile${off ? ' off' : ''}" href="#/${g.id}" data-game="${g.id}">${off ? '<span class="tile-off">Wyłączona</span>' : ''}
      <div class="tile-art" style="--tile-bg:${g.bg}">
        <div class="t-badge">${logoSvg()}</div>
        <div class="illu">${g.art()}</div>
        <div class="t-title${g.name.length > 13 ? ' long' : ''}">${esc(g.name)}</div>
        <div class="t-sub">${esc(g.sub)}</div>
        <div class="play-ov"><span>${I.play}</span></div>
      </div>
      <div class="tile-meta">${tileMeta(g)}</div>
    </a>`;
  }
  function gameThumb(id) {
    const g = GAMES.find((x) => x.id === id);
    if (!g) return '';
    return `<div class="thumb" style="background:${g.bg};display:grid;place-items:center;padding:6px">${g.art()}</div>`;
  }

  // ───────────────────────── chrome: pasek boczny, górny, dolny ─────────────────────────
  function renderNotice() {
    const el = $('#notice');
    if (!el) return;
    const u = state.user;
    el.innerHTML = u && u.approved === false ? `<div class="notice">${I.shield}<div><b>Twoje konto czeka na akceptację administratora.</b>
      Po akceptacji dostaniesz żetony powitalne i możesz zacząć grę. Nie musisz nic robić.
      <button class="btn btn-sm" id="notice-refresh">Sprawdź ponownie</button></div></div>` : '';
    $('#notice-refresh', el)?.addEventListener('click', async () => {
      try { const { user } = await api('/me'); setUser(user); if (user?.approved) toast('Konto zaakceptowane – miłej gry!', 'ok'); else if (user?.approved === false) toast('Konto nadal czeka na akceptację.'); }
      catch (e) { toast(e.message, 'err'); }
    });
  }

  function renderChrome() {
    renderNotice();
    const u = state.user;
    const r = state.route;
    const link = (href, icon, label, extra = '') =>
      `<a class="side-link ${r === href ? 'active' : ''}" href="#/${href}">${I[icon]}<span>${label}</span>${extra}</a>`;

    $('#sidebar').innerHTML = `
      <div class="sidebar-top">
        <button class="icon-btn" id="nav-close" aria-label="Menu">${I.menu}</button>
        <a class="icon-btn ${r === '' ? 'active' : ''}" href="#/" aria-label="Strona główna">${I.home}</a>
        <a class="icon-btn ${r === 'roulette' ? 'active' : ''}" href="#/roulette" aria-label="Ruletka">${I.roulette}</a>
        <a class="icon-btn ${r === 'crash' ? 'active' : ''}" href="#/crash" aria-label="Crash">${I.rocket}</a>
      </div>
      <nav class="side-group">
        ${link('', 'casino', 'Kasyno', `<span class="chev">${I.right}</span>`)}
        ${[['live', 'Na żywo'], ['table', 'Stołowe'], ['slots', 'Automaty'], ['quick', 'Szybkie gry']].map(([k, t]) =>
          `<div class="side-label">${t}</div>${shownGames().filter((g) => g.kind === k).map((g) => link(g.id, g.icon, g.name)).join('')}`).join('')}
      </nav>
      <nav class="side-group">
        <div class="side-label">Nagrody</div>
        ${link('promotions', 'gift', 'Promocje')}
        ${link('leaderboard', 'trophy', 'TOP wygrane')}
        ${link('challenges', 'trophy', 'Wyzwania tygodnia')}
        ${link('vip', 'crown', 'Klub VIP')}
        ${u ? `<div class="side-label">Konto</div>
          ${link('history', 'history', 'Historia gier')}
          ${link('stats', 'list', 'Statystyki')}
          ${link('achievements', 'star', 'Osiągnięcia', u.ach?.claim ? `<span class="side-badge ok gift">🎁 ${u.ach.claim}</span>` : '')}
          ${link('profile', 'user', 'Profil')}
          ${u.isAdmin ? link('admin', 'shield', 'Panel admina') : ''}` : ''}
      </nav>
      <nav class="side-group">
        <a class="side-link" href="poradniki/">${I.book}<span>Poradniki</span></a>
        ${link('fair', 'shield', 'Uczciwość')}
        <a class="side-link" href="#" id="resp-link">${I.heart}<span>Graj odpowiedzialnie</span></a>
      </nav>
      <div class="side-foot">ŻK – żetony kalcyjne · tylko waluta w grze</div>`;

    const shown = balNow ?? state.shownBalance ?? u?.balance ?? 0;
    $('#topbar').innerHTML = `
      <button class="icon-btn burger" id="burger" aria-label="Menu">${I.menu}</button>
      ${logo()}
      ${u ? `
        <div class="wallet">
          <div class="bal">${coin()}<span id="bal-amount">${fmt(shown)}</span></div>
          <button class="wallet-btn" id="wallet-btn" aria-label="Portfel">${I.wallet}<span>Portfel</span></button>
        </div>
        <div class="top-actions">
          <button class="icon-btn bell" id="bell-btn" aria-label="Powiadomienia">${I.bell}${u.unread ? `<span class="bell-dot">${u.unread > 9 ? '9+' : u.unread}</span>` : ''}</button>
          <button class="icon-btn" id="sound-btn" aria-label="Dźwięk" title="${Sound.enabled ? 'Wycisz dźwięki' : 'Włącz dźwięki'}">${Sound.enabled ? I.sound : I.mute}</button>
          <a class="icon-btn hide-sm" href="#/leaderboard" aria-label="Ranking">${I.trophy}</a>
          <div class="user-menu">
            <button class="icon-btn${u.av ? ' has-ava' : ''}" id="user-btn" aria-label="Konto">${u.av ? ava(u.username, u.av, 'ava-top') : I.user}</button>
          </div>
        </div>` : `
        <div class="top-actions">
          <button class="icon-btn" id="sound-btn" aria-label="Dźwięk" title="${Sound.enabled ? 'Wycisz dźwięki' : 'Włącz dźwięki'}">${Sound.enabled ? I.sound : I.mute}</button>
          <button class="btn btn-outline-orange" id="login-btn">Zaloguj się</button>
          <button class="btn btn-grad hide-sm" id="register-btn">Zarejestruj się</button>
        </div>`}`;

    $('#mobile-nav').innerHTML = `
      <button id="m-menu">${I.menu}<span>Menu</span></button>
      <a href="#/" class="${r === '' ? 'active' : ''}">${I.casino}<span>Kasyno</span></a>
      <a href="#/roulette" class="${r === 'roulette' ? 'active' : ''}">${I.roulette}<span>Ruletka</span></a>
      <a href="#/crash" class="${r === 'crash' ? 'active' : ''}">${I.rocket}<span>Crash</span></a>
      ${u ? `<a href="#/profile" class="${r === 'profile' ? 'active' : ''}">${I.user}<span>Profil</span></a>`
          : `<button id="m-login">${I.user}<span>Zaloguj</span></button>`}`;

    const sb = $('#sound-btn');
    if (sb) sb.onclick = () => { Sound.toggle(); sb.innerHTML = Sound.enabled ? I.sound : I.mute; sb.title = Sound.enabled ? 'Wycisz dźwięki' : 'Włącz dźwięki'; };
    const toggleNav = () => document.body.classList.toggle('nav-open');
    $('#burger').onclick = toggleNav;
    $('#nav-close').onclick = () => document.body.classList.remove('nav-open');
    $('#m-menu').onclick = toggleNav;
    $('#scrim').onclick = () => document.body.classList.remove('nav-open');
    $('#resp-link').onclick = (e) => { e.preventDefault(); responsibleModal(); };
    if (u) {
      $('#wallet-btn').onclick = walletModal;
      $('#bell-btn').onclick = (e) => { e.stopPropagation(); if (typeof Social !== 'undefined') Social.openBell(); };
      $('#user-btn').onclick = (e) => { e.stopPropagation(); toggleUserMenu(); };
    } else {
      $('#login-btn').onclick = () => authModal('login');
      $('#register-btn').onclick = () => authModal('register');
      $('#m-login').onclick = () => authModal('login');
    }
  }

  function toggleUserMenu() {
    const host = $('.user-menu');
    const existing = $('.dropdown:not(.closing)', host);
    const hide = (d) => { if (d.classList.contains('closing')) return; d.classList.add('closing'); setTimeout(() => d.remove(), 220); };
    if (existing) return hide(existing);
    const u = state.user;
    const dd = document.createElement('div');
    dd.className = 'dropdown';
    dd.innerHTML = `
      <div class="dd-head">${ava(u.username, u.av, 'ava-dd')}<b>${nk(u.username)}</b>VIP: ${esc(u.vip.level)}${u.isAdmin ? ' · Administrator' : ''}</div>
      <a href="#/profile">${I.user}Profil</a>
      <button data-a="wallet">${I.wallet}Portfel</button>
      <a href="#/history">${I.history}Historia gier</a>
      <a href="#/vip">${I.crown}Klub VIP</a>
      ${u.isAdmin ? `<a href="#/admin">${I.shield}Panel admina</a>` : ''}
      <button data-a="password">${I.key}Zmień hasło</button>
      <button data-a="logout">${I.logout}Wyloguj</button>`;
    host.append(dd);
    dd.onclick = (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      hide(dd);
      if (a === 'wallet') walletModal();
      if (a === 'password') passwordModal();
      if (a === 'logout') logout();
    };
    setTimeout(() => document.addEventListener('click', function off(ev) {
      if (!dd.contains(ev.target)) hide(dd);
      document.removeEventListener('click', off);
    }), 0);
  }

  // ───────────────────────── pliki gier ─────────────────────────
  // Kod gier i panelu administratora pobieramy dopiero po wejściu na ich adres. Pliki uruchamiają się po kolei,
  // a ostatni rejestruje adres przez route(). Po zmianie pliku zwiększ jego ?v= tutaj i ?v= app.js w index.html.
  const COMMON = 'js/games.js?v=170', LIVE = 'js/live.js?v=170';
  const WHEEL = ['js/wheel3d.js?v=119', 'js/r3d-loader.js?v=170', 'js/roulette-table.js?v=170'];
  const FILES = {
    __proto__: null,
    crash: [COMMON, LIVE, 'js/crash.js?v=170'],
    stock: [COMMON, LIVE, 'js/stock.js?v=170'],
    stock24: [COMMON, LIVE, 'js/stock24.js?v=170'],
    live_roulette: [COMMON, ...WHEEL, LIVE, 'js/live-roulette.js?v=170'],
    live_blackjack: [COMMON, LIVE, 'js/live-blackjack.js?v=170'],
    race: [COMMON, LIVE, 'js/race3d-loader.js?v=170', 'js/race.js?v=132'],
    spin: [COMMON, LIVE, 'js/spin.js?v=170'],
    roulette: [COMMON, ...WHEEL, 'js/roulette.js?v=170'],
    blackjack: [COMMON, 'js/blackjack.js?v=170'],
    baccarat: [COMMON, 'js/baccarat.js?v=131'],
    slots: [COMMON, 'js/slots.js?v=170'],
    nvp: [COMMON, 'js/nvp3d-loader.js?v=170', 'js/nvp-audio.js?v=119', 'js/nvp.js?v=145'],
    zule: [COMMON, 'js/zule.js?v=162'],
    forge: [COMMON, 'js/forge.js?v=162'],
    coinpush: [COMMON, 'js/coinpush.js?v=162'],
    mines: [COMMON, 'js/mines.js?v=170'],
    tower: [COMMON, 'js/tower.js?v=170'],
    plinko: [COMMON, 'js/plinko.js?v=170'],
    cross: [COMMON, 'js/cross.js?v=162'],
    drill: [COMMON, 'js/drill.js?v=162'],
    dice: [COMMON, 'js/dice.js?v=170'],
    ustawka3d: ['css/ustawka.css?v=169', COMMON, 'js/ustawka3d.js?v=170'],
    history: [COMMON],                                    // opisy zakładów (betDesc)
    admin: [COMMON, 'js/admin.js?v=169'],
  };
  const files = new Map();      // plik → obietnica; każdy uruchamia się najwyżej raz
  const loaded = new Set();     // pliki już uruchomione
  const pageReady = (name) => (FILES[name] || []).every((src) => loaded.has(src));

  function addToHead(tag, attrs) {
    const el = Object.assign(document.createElement(tag), attrs);
    // arkusz gry przed look.css, żeby kolejność reguł była taka jak zawsze
    document.head.insertBefore(el, attrs.rel === 'stylesheet' ? $('link[href^="css/look.css"]') : null);
    return el;
  }
  function loadFile(src) {
    if (!files.has(src)) {
      files.set(src, new Promise((resolve, reject) => {
        const el = src.startsWith('css/') ? addToHead('link', { rel: 'stylesheet', href: src }) : addToHead('script', { src });
        el.onload = () => { loaded.add(src); resolve(); };
        el.onerror = () => {
          el.remove(); files.delete(src);                 // następna próba pobierze plik od nowa
          reject(Object.assign(new Error('Nie udało się pobrać ' + src), { offline: true }));
        };
      }));
    }
    return files.get(src);
  }
  async function loadFiles(name) {
    // wszystkie pobierają się naraz, uruchamiają się po kolei; po błędzie następne już nie ruszą
    const hints = FILES[name].filter((src) => src.startsWith('js/') && !files.has(src)).map((href) => addToHead('link', { rel: 'preload', as: 'script', href }));
    try { for (const src of FILES[name]) await loadFile(src); } finally { hints.forEach((el) => el.remove()); }
    if (!routes[name]) throw new Error('Plik strony nie zadziałał: ' + name);
  }

  // ───────────────────────── routing ─────────────────────────
  function route(name, fn) { routes[name] = fn; }
  function onLeave(fn) { leaveHandlers.push(fn); }

  // Te same przyciski pozostają w grze (obsługa dotyku, disabled i inert).
  // Na wąskim ekranie rezerwujemy pod przewijaną treścią miejsce na ich wiersze.
  function mobileActions(view) {
    const side = $('.game-side', view);
    if (!side) return;
    const main = view.closest('.main');
    const mq = matchMedia('(max-width: 1100px)');
    const poker = $('#sp-actions', view);
    const wheel = $('.r-dock', view);
    const chips = $('#lr-stage', view) && $('#chips', side);
    const observer = new MutationObserver(sync);
    let placed = [];
    function sync() {
      const primary = [], secondary = [];
      if (mq.matches && !wheel) {
        const buttons = $$('button.btn-lg, button[data-a], button[data-dock-action], #sp-bots, #sp-leave, #mn-rand, #tw-rand, #lr-double, #lr-clear', side);
        if (poker) buttons.push(...$$('button[data-a]', poker));
        for (const btn of buttons) {
          if (btn.closest('.chat-box, .presets, form, details, [hidden], .hidden') || !btn.getClientRects().length) continue;
          const extra = btn.dataset.a || btn.dataset.dockAction === 'sell';
          (extra ? secondary : primary).push(btn);
        }
      }
      const next = [...primary, ...secondary];
      const layout = !mq.matches ? '' : wheel ? 'wheel' : chips ? 'chips'
        : primary.length && secondary.length ? 'two' : next.length ? 'one' : '';
      if (main.dataset.dock === layout && next.length === placed.length && next.every((b, i) => b === placed[i])) return;
      observer.disconnect();
      for (const b of placed) {
        b.removeAttribute('data-slot');
        b.style.removeProperty('--column');
        b.style.removeProperty('--columns');
      }
      placed = next;
      const row = (buttons, level) => buttons.forEach((b, i) => {
        b.dataset.slot = level;
        b.style.setProperty('--column', i);
        b.style.setProperty('--columns', buttons.length);
      });
      row(primary, 'base');
      row(secondary, primary.length ? 'extra' : 'base');
      if (layout) main.dataset.dock = layout;
      else main.removeAttribute('data-dock');
      if (mq.matches && !wheel) {
        const opts = { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] };
        observer.observe(side, opts);
        if (poker) observer.observe(poker, opts);
      }
    }
    mq.addEventListener('change', sync);
    sync();
    if (mq.matches) main.scrollTop = 0;
    onLeave(() => {
      observer.disconnect();
      mq.removeEventListener('change', sync);
      if (mq.matches) main.scrollTop = 0;
      main.removeAttribute('data-dock');
    });
  }

  let shownHash = '#/';
  /** Link #/wallet (np. z powiadomienia) otwiera portfel nad bieżącą stroną zamiast osobnej podstrony. */
  function walletLink() {
    if (location.hash !== '#/wallet') return false;
    history.replaceState(null, '', shownHash);
    walletModal();
    return true;
  }

  function render() {
    if (location.hash === '#/credit') history.replaceState(null, '', '#/');
    shownHash = location.hash || '#/';
    leaveHandlers.forEach((fn) => { try { fn(); } catch { /* ignoruj */ } });
    leaveHandlers = [];
    viewNo++;
    revealBalance(true);
    stopBalance();
    const name = location.hash.replace(/^#\/?/, '').split('?')[0];
    // przy przejściu do innej strony uciszamy dźwięki zaplanowane przez poprzednią grę
    const target = (routes[name] || FILES[name]) && !gameHidden(name) ? name : '';
    if (typeof Sound !== 'undefined' && target !== state.route) Sound.cancel();
    state.route = target;
    document.body.classList.remove('nav-open');
    renderChrome();
    const view = $('#view');
    if (pageReady(target)) openView(view); else loadView(view);
    refreshConfig();
  }
  const waitHtml = (text) => `<div class="empty" role="status" style="padding:80px 20px">${logoSvg().replace('<svg', '<svg style="width:56px;height:56px;margin:0 auto 14px"')}${text}</div>`;
  /** Strona, której pliki trzeba najpierw pobrać. Gdy gracz w tym czasie przejdzie dalej, już się nie otworzy. */
  async function loadView(view) {
    const name = state.route, no = viewNo;
    view.innerHTML = waitHtml('Wczytywanie…');
    window.scrollTo(0, 0);
    try {
      await loadFiles(name);
      if (no === viewNo) openView(view);
    } catch (e) {
      if (no !== viewNo) return;
      console.error(e);
      const game = GAMES.find((g) => g.id === name);
      // brak pliku: ponawiamy samo pobieranie; każdy inny błąd: tylko odświeżenie strony uruchomi kod od nowa
      view.innerHTML = `<div class="card" role="alert"><h3>Nie udało się wczytać ${game ? `gry ${esc(game.name)}` : 'strony'}</h3>
        <p class="muted">Sprawdź połączenie z internetem i spróbuj ponownie.</p>
        <button class="btn btn-blue" ${e.offline ? 'data-retry' : 'data-reload'}>Spróbuj ponownie</button></div>`;
      if (e.offline) $('[data-retry]', view).onclick = render;
    }
  }
  /** Rysuje stronę state.route (jej pliki są już wczytane). */
  function openView(view) {
    view.innerHTML = '';
    window.scrollTo(0, 0);
    view.classList.remove('view-in'); void view.offsetWidth; view.classList.add('view-in');   // płynne wejście podstrony
    (routes[state.route])(view);
    // strona gry: nagłówek h1 dla czytników ekranu i wyszukiwarek (widać go tylko dla nich)
    const game = GAMES.find((g) => g.id === state.route);
    if (game && !$('h1', view)) view.insertAdjacentHTML('afterbegin', `<h1 class="sr-only">${esc(game.name)} – ${BRAND}</h1>`);
    mobileActions(view);
    if (gameOff(state.route)) {
      view.insertAdjacentHTML('afterbegin', `<div class="notice game-off-note">${I.shield}<div><b>Ta gra jest chwilowo wyłączona przez administratora.</b>
        Nie można postawić nowej stawki – jeśli masz trwającą grę, możesz ją dokończyć.</div></div>`);
    }
    tokenPill();
  }
  // co minutę (przy zmianie strony) pobieramy ustawienia – np. włączone / wyłączone gry
  let configAt = Date.now();
  function refreshConfig() {
    if (Date.now() - configAt < 60000 || !configured()) return;
    configAt = Date.now();
    api('/config').then((c) => {
      const offered = () => JSON.stringify([state.config?.disabledGames || [], shownGames().length]);
      const before = offered();
      state.config = c;
      if (offered() !== before) render();
    }).catch(() => {});
  }

  // ───────────────────────── strona główna ─────────────────────────
  const SLIDES = [
    { tag: '#WITAJ W PIEKLE', title: 'Diabełskie Kasyno — tylko dla znajomych. Graj o żetony kalcyjne!', cta: 'Zagraj teraz', href: '#/roulette',
      big: 'LOGO', bg: 'radial-gradient(circle at 75% 45%, #d1153a 0%, #7a1036 30%, #2a0a14 60%, #120609 100%)' },
    { tag: '#NA ŻYWO', title: 'Crash — wypłać, zanim diabeł wysadzi mnożnik!', cta: 'Zagraj w Crash', href: '#/crash',
      big: '×100?', bg: 'radial-gradient(circle at 70% 45%, #ff7a1a 0%, #b5179e 38%, #3a0b4e 66%, #120609 100%)' },
    { tag: '#NA ŻYWO', title: 'Giełda — kup po 100, sprzedaj, zanim przyjdzie krach!', cta: 'Zagraj w Giełdę', href: '#/stock',
      big: '📈 📉', bg: 'radial-gradient(circle at 72% 45%, #22c55e 0%, #0f766e 34%, #12324a 64%, #120609 100%)' },
    { tag: '#BONUS', title: 'Odbieraj darmowe żetony co godzinę, co tydzień i co miesiąc!', cta: 'Sprawdź', href: '#/promotions',
      big: 'BONUS<br>CO 1H', bg: 'radial-gradient(circle at 70% 50%, #ff7a1a 0%, #c2185b 35%, #4a1270 65%, #120609 100%)' },
    { tag: '#BLACKJACK', title: 'Pokonaj krupiera — blackjack płaci 3 do 2', cta: 'Usiądź przy stole', href: '#/blackjack',
      big: '21', bg: 'radial-gradient(circle at 72% 45%, #1fbf75 0%, #0b6b45 35%, #0a2a1c 65%, #120609 100%)' },
    { tag: '#AUTOMAT', title: 'Ustawka — automat z kaskadami i mnożnikami BUM!', cta: 'Zagraj w Ustawkę', href: '#/zule',
      big: 'BUM!', bg: 'linear-gradient(165deg,#ffb23d 0%,#d4142e 50%,#3a0a1e 100%)' },
    { tag: '#PORADNIKI', title: 'Poznaj zasady wybranych gier i sprawdź swoje szanse', cta: 'Czytaj poradniki', href: 'poradniki/',
      big: '35:1<br>21', bg: 'radial-gradient(circle at 72% 45%, #f6c544 0%, #b45309 36%, #3a1a06 66%, #120609 100%)' },
  ];

  // Poradniki (osobne strony HTML w docs/poradniki) – kafelki na stronie głównej.
  const GUIDES = [
    ['ruletka', 'Ruletka', 'Zakłady, wypłaty i szanse', '35:1', '#e0213f, #7c0f2c, #140b0f'],
    ['blackjack', 'Blackjack', 'Strategia podstawowa w tabelach', '21', '#1fbf75, #0b6b45, #140b0f'],
    ['poker-texas-holdem', 'Poker', 'Układy, outy i turniej', 'A♠ K♠', '#1fbf75, #0b6b45, #140b0f'],
    ['crash', 'Crash', 'Kiedy wypłacić', '×2,00', '#a855f7, #6b21a8, #140b0f'],
    ['kosci', 'Kości', 'Szansa a mnożnik', '99/x', '#a855f7, #6b21a8, #140b0f'],
    ['miny-i-wieza', 'Miny i Wieża', 'Mnożniki i szanse', '5×5', '#a855f7, #6b21a8, #140b0f'],
    ['plinko', 'Plinko', 'Rozkład kulek i ryzyko', 'C(n,k)', '#a855f7, #6b21a8, #140b0f'],
    ['automaty-rtp', 'Automaty', 'RTP i zmienność', '96%', '#f6c544, #b45309, #140b0f'],
  ];

  function homeView(view) {
    const u = state.user;
    view.innerHTML = `
      ${u ? '' : `<div class="guest-note">${I.shield}<div><b>Kasyno bez pieniędzy</b><span class="gn-long"> – gra się tylko o darmowe żetony, nie da się ich kupić ani wypłacić</span><span class="gn-short"> – tylko darmowe żetony</span></div>
        <button class="btn btn-ghost btn-sm" id="guest-more">Więcej</button></div>`}
      <section class="hero" id="hero">
        <div class="hero-track">${SLIDES.map((s) => `
          <div class="slide" style="--slide-bg:${s.bg}">
            <div class="slide-art"><div class="big${s.big === 'LOGO' ? ' logo-art' : ''}">${s.big === 'LOGO' ? logoSvg() : s.big}</div></div>
            <div class="slide-text"><div class="tag">${s.tag}</div><h2>${s.title}</h2>
              <a class="btn btn-white" href="${s.href}">${s.cta}</a></div>
          </div>`).join('')}</div>
        <button class="hero-arrow prev" aria-label="Poprzedni">${I.left}</button>
        <button class="hero-arrow next" aria-label="Następny">${I.right}</button>
        <div class="hero-dots">${SLIDES.map((_, i) => `<button data-i="${i}" aria-label="Slajd ${i + 1}"></button>`).join('')}</div>
      </section>

      <section class="wins-strip" hidden>
        <button class="strip-arrow prev" aria-label="Wstecz">${I.left}</button>
        <div class="wins-viewport"><div class="wins-track" id="wins-track"></div></div>
        <button class="strip-arrow next" aria-label="Dalej">${I.right}</button>
      </section>

      <section class="section home-recent">
        <div class="cat-cards" id="recent-cards"></div>
      </section>

      ${u ? `<section class="section home-progress">
        <div class="section-head"><h2>${I.crown}Twoje postępy</h2><a class="section-more" href="#/vip">Poziomy VIP ›</a></div>
        ${vipCard(u, true)}
        <div id="home-ach" class="home-ach-wrap"></div>
      </section>` : ''}

      <section class="section home-games">
        <div class="filters">
          <label class="search">${I.search}<input id="g-search" placeholder="Szukaj gry…" autocomplete="off"></label>
          <div class="tabs" id="g-tabs">
            <button data-c="all" class="active">${I.casino}Wszystkie</button>
            <button data-c="live">${I.live}Na żywo</button>
            <button data-c="table">${I.spade}Stołowe</button>
            <button data-c="slots">${I.slots}Automaty</button>
            <button data-c="quick">${I.bomb}Szybkie gry</button>
          </div>
          <button class="btn btn-green" id="random-game" style="border-radius:999px">${I.shuffle}Losowa gra</button>
        </div>
        <div class="games-grid" id="games-grid"></div>
      </section>

      <section class="section" id="home-nums-sec" hidden>
        <div class="section-head"><h2>${I.roulette}Ostatnie numery ruletki</h2></div>
        <div class="card"><div class="last-nums" id="home-nums" style="max-width:none"><span class="muted">Brak spinów — zakręć jako pierwszy!</span></div></div>
      </section>
      <section class="section">
        <div class="section-head"><h2>${I.book}Poradniki</h2><a class="section-more" href="poradniki/">Wszystkie poradniki ›</a></div>
        <div class="guide-grid">${GUIDES.map(([f, t, d, big, c]) => {
          const [a, b, e] = c.split(', ');
          return `<a class="guide-tile" href="poradniki/${f}.html" style="--g-bg:radial-gradient(circle at 70% 40%, ${a} 0%, ${b} 40%, ${e} 75%, #120609 100%)">
            <span class="g-art">${big}</span><b>${t}</b><small>${d}</small></a>`; }).join('')}</div>
      </section>
      ${window.Ads?.slot('section') || ''}`;
    window.Ads?.fill(view);

    // karuzela
    const track = $('.hero-track', view);
    const dots = $$('.hero-dots button', view);
    let idx = 0;
    const slides = $$('.slide', track);
    const go = (i) => {
      idx = (i + SLIDES.length) % SLIDES.length;
      slides.forEach((sl, j) => { sl.classList.toggle('on', j === idx); sl.inert = j !== idx; });
      dots.forEach((d, j) => d.classList.toggle('active', j === idx));
    };
    go(0);
    // slajdy przenikają się co 8 s; po kliknięciu strzałki odliczanie zaczyna się od nowa
    // (przy ograniczeniu ruchu w systemie baner i pasek wygranych przesuwa tylko gracz)
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const tick = () => { if (!document.hidden && !still.matches) go(idx + 1); };
    let timer = setInterval(tick, 8000);
    const resetTimer = () => { clearInterval(timer); timer = setInterval(tick, 8000); };
    $('.hero-arrow.prev', view).onclick = () => { go(idx - 1); resetTimer(); };
    $('.hero-arrow.next', view).onclick = () => { go(idx + 1); resetTimer(); };
    dots.forEach((d) => (d.onclick = () => { go(+d.dataset.i); resetTimer(); }));
    onLeave(() => clearInterval(timer));

    // gry + filtr
    let cat = 'all';
    const drawGames = () => {
      const q = $('#g-search').value.trim().toLowerCase();
      const list = shownGames().filter((g) => (cat === 'all' || g.kind === cat) && (!q || (g.name + ' ' + g.sub).toLowerCase().includes(q)));
      const html = list.length ? list.map(gameTile).join('') : '<div class="empty">Brak gier pasujących do wyszukiwania.</div>';
      // przerysowujemy tylko przy zmianie – inaczej odświeżanie lobby restartowałoby animację kafelka pod kursorem
      const grid = $('#games-grid');
      if (grid._html !== html) { grid._html = html; grid.innerHTML = html; }
    };
    drawGames();
    $('#g-search').oninput = drawGames;
    $$('#g-tabs button').forEach((b) => (b.onclick = () => {
      cat = b.dataset.c;
      $$('#g-tabs button').forEach((x) => x.classList.toggle('active', x === b));
      drawGames();
    }));
    $('#guest-more', view)?.addEventListener('click', welcomeModal);
    const randomGame = () => { const on = shownGames().filter((g) => !gameOff(g.id)); location.hash = '#/' + on[Math.floor(Math.random() * on.length)].id; };
    $('#random-game').onclick = randomGame;

    if (u && typeof Social !== 'undefined') Social.homeAch($('#home-ach'));
    // ostatnio grane (tylko zalogowani)
    let recent = null;
    const rundy = (n) => { const d = n % 10, t = n % 100; return `${n} ${n === 1 ? 'runda' : d >= 2 && d <= 4 && (t < 12 || t > 14) ? 'rundy' : 'rund'}`; };
    // dwa duże kafelki: 2 ostatnio grane gry; brakujące miejsca (albo gość) – polecane gry na żywo
    const drawRecent = () => {
      const el = $('#recent-cards');
      if (!el) return;
      const list = (recent || []).map((r) => ({ r, g: GAMES.find((x) => x.id === r.game) })).filter((x) => x.g).slice(0, 2);
      for (const id of ['live_roulette', 'crash', 'plinko']) {
        if (list.length >= 2) break;
        if (!list.some((x) => x.g.id === id)) list.push({ g: GAMES.find((x) => x.id === id) });
      }
      const html = list.map(({ g, r }) => {
        return `<a class="cat-card" href="#/${g.id}" data-game="${g.id}">
          <div class="cc-art" style="--cc-bg:${g.bg}"><h3>${esc(g.name)}</h3>${g.art()}</div>
          <div class="cc-foot">${r ? `${I.history}Ostatnio grane<span class="right">${ago(r.last)} · <b>${rundy(r.rounds)}</b></span>`
            : `${I[g.icon] || I.flame}${esc(g.sub)}<span class="right">${tileMeta(g)}</span>`}</div>
        </a>`;
      }).join('');
      if (el._html !== html) { el._html = html; el.innerHTML = html; }
    };
    drawRecent();
    if (u) api('/recent').then((d) => { recent = d.games; drawRecent(); }).catch(() => {});

    // pasek wygranych
    let winIdx = 0;
    const strip = () => {
      const t = $('#wins-track');
      const card = t?.querySelector('.win-card');
      if (!card) return;
      const w = card.offsetWidth + 12;
      const vis = Math.max(1, Math.floor(t.parentElement.offsetWidth / w));
      const max = Math.max(0, t.children.length - vis);
      winIdx = Math.min(Math.max(winIdx, 0), max);
      t.style.transform = `translateX(-${winIdx * w}px)`;
    };
    $('.strip-arrow.prev', view).onclick = () => { winIdx--; strip(); };
    $('.strip-arrow.next', view).onclick = () => { winIdx++; strip(); };

    const load = async () => {
      try {
        state.lobby = await api('/lobby');
      } catch { return; }
      if (!$('#games-grid')) return;   // gracz zdążył wyjść ze strony głównej, zanim lista przyszła
      const L = state.lobby;
      drawGames();
      drawRecent();
      const t = $('#wins-track');
      if (loginWall('x')) $('.wins-strip', view)?.remove();
      else if (t) {
        $('.wins-strip', view).hidden = !L.wins.length;
        t.innerHTML = L.wins.length ? L.wins.map((w) => `
          <div class="win-card">${gameThumb(w.game)}
            <div style="min-width:0"><div class="who">${nk(w.username)} wygrał(a)</div>
            <div class="amt">${fmt(w.payout)} ŻK</div>
            <div class="game">w grze ${esc(gameName(w.game))} · ${x2(w.payout / w.bet)}</div></div>
          </div>`).join('') : '<div class="wins-empty">Jeszcze nikt nic nie wygrał. Może Ty będziesz pierwszy?</div>';
        strip();
      }
      const nums = $('#home-nums');
      if (nums && L.lastNumbers.length) { nums.innerHTML = L.lastNumbers.map(numChip).join(''); $('#home-nums-sec', view).hidden = false; }
    };
    load();
    const lt = setInterval(() => { if (!still.matches) { winIdx++; strip(); } }, 4000);
    const lr = setInterval(() => { if (!document.hidden) load(); }, 20000);
    onLeave(() => { clearInterval(lt); clearInterval(lr); });
  }

  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const colorOf = (n) => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
  const numChip = (n) => `<span class="num-chip ${colorOf(n)}">${n}</span>`;

  function vipCard(u, slim = false) {
    return `<div class="card vip-card${slim ? ' slim' : ''}">
      <svg class="star" viewBox="0 0 64 64"><path d="M32 6l7.6 16.2 17.4 2.3-12.8 12.2 3.2 17.6L32 45.6l-15.4 8.7 3.2-17.6L7 24.5l17.4-2.3z" fill="none" stroke="#c69c6d" stroke-width="5" stroke-linejoin="round"/></svg>
      <div class="vip-body">
        <div class="vip-row"><span>${nk(u.username)}</span><span class="pct">${u.vip.progress.toFixed(2).replace('.', ',')}%</span></div>
        <div class="bar"><i style="width:${u.vip.progress}%"></i></div>
        <div class="vip-row levels"><span>${esc(u.vip.level)} · bonusy ×${String(u.vip.bonusMult ?? 1).replace('.', ',')}</span><span>${esc(u.vip.next ?? 'Maksymalny poziom')}${u.vip.nextBonusMult ? ' · ×' + String(u.vip.nextBonusMult).replace('.', ',') : ''}</span></div>
        ${u.vip.nextFrom ? `<div class="dim" style="font-size:13px;margin-top:4px">Do poziomu ${esc(u.vip.next)} brakuje ${fmt(Math.max(0, u.vip.nextFrom * 100 - u.wagered))} ŻK obrotu.</div>` : ''}
      </div></div>`;
  }

  // ───────────────────────── rakeback (co tydzień) ─────────────────────────
  const pctTxt = (p) => String(Number(p)).replace('.', ',');
  const dayMonth = (ts) => new Date(ts).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
  /** Rakeback w portfelu: zwrot procentu obrotu z zeszłego tygodnia (serwer liczy kwotę i pilnuje jednego odbioru). */
  async function rakebackBox(host, rb = null, onClaim = null) {
    if (!host || !state.user) return;
    const c = state.config, u = state.user, pct = pctTxt(c.rakebackPct);
    // stawki w grach: najwyżej połowa przewagi kasyna danej gry – grupujemy gry o tej samej stawce
    const groups = {};
    for (const [g, r] of Object.entries(c.rakebackRates || {})) (groups[r] ||= []).push(gameName(g));
    const rates = Object.keys(groups).sort((a, b) => b - a)
      .map((r) => `<li><b>${pctTxt(r)}%</b> – ${groups[r].sort((a, b) => a.localeCompare(b, 'pl')).join(', ')}</li>`).join('');
    const about = `Co tydzień oddajemy do ${pct}% Twojego obrotu (suma stawek) z poprzedniego tygodnia – bez względu na to, czy wygrywasz, czy przegrywasz. Tydzień liczymy od poniedziałku do niedzieli, a rakeback odbierasz przez cały następny tydzień.`;
    const fine = `${rates ? `<ul style="margin:8px 0;padding-left:18px">${rates}</ul>` : ''}W każdej grze oddajemy najwyżej połowę przewagi kasyna tej gry, więc rakeback zmniejsza straty, ale nie da się na nim zarobić.`;
    try { rb ||= await api('/rakeback'); } catch { host.innerHTML = ''; return; }
    if (!host.isConnected) return;
    const L = rb.last, C = rb.current;
    const can = !L.claimedAt && L.amount >= 100 && u.approved !== false;
    const head = L.claimedAt ? `Odebrano ${fmt(L.amount)} ŻK` : L.amount >= 100 ? `${fmt(L.amount)} ŻK do odebrania` : 'Brak rakebacku za zeszły tydzień';
    const lastLine = L.claimedAt ? `Kolejny w poniedziałek ${dayMonth(C.endsAt)}.`
      : L.amount >= 100 ? `Za tydzień od ${dayMonth(L.weekStart)} (obrót ${fmt(L.wagered)} ŻK). Odbierz do niedzieli – potem przepada.`
      : `Obrót w zeszłym tygodniu: ${fmt(L.wagered)} ŻK – za mało (min. 1 ŻK rakebacku).`;
    host.innerHTML = `<div class="stat rb-box" style="background:var(--bg);margin-bottom:10px">
        <div style="display:flex;align-items:center;gap:12px">
          <div style="flex:1"><div class="k">Rakeback <span class="dim">· co tydzień, do ${pct}% obrotu</span></div>
            <div style="font-weight:800">${head}</div><div class="s">${lastLine}</div></div>
          <button class="btn btn-green" data-rb ${can ? '' : 'disabled'}>${I.gift}${L.claimedAt ? 'Odebrano' : 'Odbierz'}</button>
        </div>
        <div class="s" style="margin-top:8px">W tym tygodniu: obrót <b>${fmt(C.wagered)} ŻK</b> → <b>${fmt(C.amount)} ŻK</b> do odebrania od poniedziałku ${dayMonth(C.endsAt)}.</div>
        <details class="dim" style="font-size:13px;margin-top:8px"><summary>Jak działa rakeback?</summary>${about} ${fine}</details>
      </div>`;
    const btn = $('[data-rb]', host);
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const from = ptOf(btn);
        const r = await api('/rakeback', {});
        setUser(r.user);
        onClaim?.(r.user);
        giftCoins(from, r.amount);
        Sound.play('bonus');
        toast(`Rakeback: +${fmt(r.amount)} ŻK`, 'ok');
        rakebackBox(host, r.rakeback, onClaim);
      } catch (ex) { toast(ex.message, 'err'); btn.disabled = false; }
    };
  }

  // ───────────────────────── darmowe koło (promocje) ─────────────────────────
  // Jedno kręcenie na 24 godziny. Pole losuje serwer (dk_wheel_spin) i on pilnuje czasu – strona tylko zatrzymuje koło
  // na polu z odpowiedzi. Wszystkie pola są równe, więc szansa na kwotę = liczba pól z tą kwotą.
  const wheelAmt = (v) => `${Number(v).toLocaleString('pl-PL')} ŻK`;
  /** Szanse z listy pól: [[kwota, procent], …] od najmniejszej kwoty. */
  function wheelOdds(prizes) {
    const n = new Map();
    prizes.forEach((p) => n.set(Number(p), (n.get(Number(p)) || 0) + 1));
    return [...n].sort((a, b) => a[0] - b[0]).map(([p, k]) => [p, (k / prizes.length) * 100]);
  }
  function wheelDisc(prizes) {
    const step = 360 / prizes.length, top = Math.max(...prizes), flat = top === Math.min(...prizes), R = 180;
    const at = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`; };
    return `<svg viewBox="-200 -200 400 400" aria-hidden="true"><circle class="fw-rim" r="190"/>
      ${prizes.map((p, i) => `<path class="fw-f ${!flat && p === top ? 'top' : i % 2 ? 'odd' : ''}" d="M0 0L${at((i - 0.5) * step, R)}A${R} ${R} 0 0 1 ${at((i + 0.5) * step, R)}Z"/>`).join('')}
      <path class="fw-win" d="M0 0L${at(-0.5 * step, R)}A${R} ${R} 0 0 1 ${at(0.5 * step, R)}Z"/>
      ${prizes.map((p, i) => `<g class="fw-t ${!flat && p === top ? 'top' : ''}" transform="rotate(${i * step})"><text y="-126">${Number(p)}</text><text class="u" y="-104">ŻK</text></g>`).join('')}
      ${prizes.map((p, i) => `<circle class="fw-peg" r="4.5" transform="rotate(${(i + 0.5) * step}) translate(0 -186)"/>`).join('')}</svg>`;
  }
  /** Ile zostało do kręcenia: „23 godz. 59 min”, „59 min 12 s”, „12 s”. */
  function wheelLeft(ms) {
    const s = Math.max(1, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h} godz. ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
  }

  function wheelCard(host) {
    let prizes = state.config.wheelPrizes;
    if (!host || !Array.isArray(prizes) || !prizes.length) return;   // baza bez koła: karty nie ma
    const DAY = 864e5, FULL = 620;                    // FULL: pełna prędkość koła w stopniach na sekundę
    host.innerHTML = `<div class="promo-card fw-card">
      <div class="fw-stage"><div class="fw-disc"></div><div class="fw-hub">${logoSvg()}</div>
        <svg class="fw-ptr" viewBox="0 0 36 50" aria-hidden="true"><path d="M18 48L4.5 17a14.5 14.5 0 1 1 27 0z"/><circle cx="18" cy="14" r="5"/></svg></div>
      <div class="fw-side">
        <div class="tag">#DARMOWE KOŁO</div>
        <h3></h3>
        <p class="muted">Wynik losuje serwer. Nie zależy od salda, poziomu VIP ani od tego, jak Ci idzie w grach.</p>
        <button type="button" class="btn btn-lg fw-btn"></button>
        <p class="fw-msg" role="status"></p>
        <div class="fw-odds"></div>
      </div></div>`;
    const disc = $('.fw-disc', host), ptr = $('.fw-ptr', host), btn = $('.fw-btn', host), msg = $('.fw-msg', host);
    let busy = false, lost = false, note = null, startedAt = 0, hit = -1;
    let ang = 0, vel = 0, goal = null, plan = null, raf = 0, prev = 0, ptrA = 0, tickAt = 0;

    const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || (typeof FX !== 'undefined' && !FX.enabled());
    const left = () => { const w = state.user?.wheel; return w ? (w.readyAt ?? 0) - Date.now() : 0; };
    const place = () => { disc.style.transform = `rotate(${ang.toFixed(3)}deg)`; ptr.style.transform = `rotate(${(-ptrA).toFixed(2)}deg)`; };

    function drawPrizes() {
      const low = Math.min(...prizes), high = Math.max(...prizes);
      $('h3', host).textContent = `${low === high ? wheelAmt(low) : `Od ${Number(low).toLocaleString('pl-PL')} do ${wheelAmt(high)}`} raz na 24\u00a0godziny`;
      disc.innerHTML = wheelDisc(prizes);
      $('.fw-odds', host).innerHTML = `<span class="k">Szanse</span><ul>${wheelOdds(prizes).map(([p, c]) => `<li><b>${wheelAmt(p)}</b> ${Math.round(c * 10) / 10}%</li>`).join('')}</ul>`;
    }
    const fieldOf = (cents) => prizes.findIndex((p) => Math.round(p * 100) === Number(cents));
    /** Obrót, przy którym podane pole jest pod wskaźnikiem (-1 = bez nagrody, wtedy najmniejsza kwota). */
    const angleOf = (i) => -(i < 0 ? prizes.indexOf(Math.min(...prizes)) : i) * (360 / prizes.length);
    function rest(i) {
      hit = i; ang = angleOf(i); ptrA = 0;
      place(); mark();
    }
    /** Podświetlenie wylosowanego pola (osobny kształt na wierzchu – sąsiednie pola nie zasłaniają obrysu). */
    function mark() {
      const win = $('.fw-win', disc);
      win.classList.toggle('on', !busy && hit >= 0);
      win.setAttribute('transform', `rotate(${Math.max(0, hit) * (360 / prizes.length)})`);
    }

    function paint() {
      const u = state.user, wait = left();
      const look = (text, cls, on, icon = I.gift) => { btn.className = `btn btn-lg fw-btn ${cls}`; btn.disabled = !on; btn.innerHTML = `${icon}<span>${text}</span>`; };
      let info = note;
      if (!u) look('Zaloguj się, aby zakręcić', 'btn-white', true, '');
      else if (busy) look(lost ? 'Sprawdzam…' : 'Losowanie…', 'btn-green', false);
      else if (u.approved === false) { look('Zakręć kołem', 'btn-green', false); info ||= { text: 'Twoje konto czeka na akceptację administratora. Zakręcisz, gdy zostanie zaakceptowane.' }; }
      else if (lost) look('Sprawdź ponownie', 'btn-blue', true, '');
      else if (wait > 0) { look(`Kolejne za ${wheelLeft(wait)}`, 'btn-green', false, ''); if (u.wheel?.last) info ||= { text: `Ostatnia nagroda: ${wheelAmt(u.wheel.last / 100)}.` }; }
      else look('Zakręć kołem', 'btn-green', true);
      msg.textContent = info?.text || '';
      msg.className = `fw-msg ${info?.cls || ''}`;
      mark();
    }

    // ── ruch: rozpęd → stała prędkość do odpowiedzi serwera → płynne hamowanie na wylosowanym polu ──
    function frame(ts) {
      raf = 0;
      if (!host.isConnected) { plan?.done(); return; }
      const step = 360 / prizes.length, dt = Math.min(0.2, (ts - prev) / 1000), was = Math.floor((ang + step / 2) / step);
      prev = ts;
      if (!plan && goal && vel >= FULL) {
        // droga hamowania dobrana tak, żeby prędkość na jej początku była równa obecnej (bez szarpnięcia)
        let dist = (((goal.to - ang) % 360) + 360) % 360 + (goal.fast ? 0 : 720);
        if (dist < 150) dist += 360;
        plan = { from: ang, dist, t0: ts, ms: (3000 * dist) / FULL, done: goal.done };
        goal = null;
      }
      if (plan) {
        const f = Math.min(1, (ts - plan.t0) / plan.ms);
        ang = plan.from + plan.dist * (1 - (1 - f) ** 3);
        if (f === 1) { const { done } = plan; plan = null; vel = 0; ptrA = 0; place(); done(); return; }
      } else {
        vel = Math.min(FULL, vel + (FULL * dt) / 0.35);
        ang += vel * dt;
      }
      // kołek na granicy pól odchyla wskaźnik i go puszcza
      const phase = ((((ang + step / 2) % step) + step) % step) / step;
      ptrA = phase < 0.2 ? Math.max(ptrA * 0.8, phase * 110) : ptrA * 0.8;
      if (Math.floor((ang + step / 2) / step) !== was && ts - tickAt > 60) { tickAt = ts; Sound.play('tick', 0.7); }
      place();
      raf = requestAnimationFrame(frame);
    }
    function go() { vel = 0; goal = plan = null; prev = performance.now(); raf ||= requestAnimationFrame(frame); }
    const halt = (g) => new Promise((done) => { if (raf) goal = { ...g, done }; else done(); });

    /** Nagroda na pasek salda. Gdy w trakcie losowania doszła inna odpowiedź (np. odebrany bonus), jej saldo może nie mieć nagrody – wtedy pytamy o aktualne. */
    async function settle(u, instant) {
      setUser(u, instant);
      if (betUser() !== u) try { setUser((await api('/me')).user, instant); } catch { /* pokaże je następne odświeżenie */ }
    }

    async function spin() {
      if (busy) return;
      busy = true; note = null; startedAt = Date.now();
      paint();
      if (!calm()) go();                               // ograniczony ruch: od razu wynik, bez kręcenia
      let r;
      try { r = await api('/games/wheel/spin', {}); } catch (e) { await halt({ to: angleOf(-1), fast: true }); check(e); return; }   // bez wyniku koło staje na najmniejszej kwocie
      if (!host.isConnected) { settle(r.user, true); return; }
      if (JSON.stringify(r.prizes) !== JSON.stringify(prizes)) { prizes = state.config.wheelPrizes = r.prizes; drawPrizes(); }   // admin zmienił nagrody
      // miejsce zatrzymania wewnątrz pola jest przypadkowe i zawsze z dala od granicy
      await halt({ to: -(r.field + (Math.random() - 0.5) * 0.5) * (360 / prizes.length), fast: typeof FX !== 'undefined' && FX.turbo() });
      busy = false; hit = r.field;
      if (calm()) rest(r.field);
      if (!host.isConnected) { settle(r.user, true); return; }
      note = { text: `Nagroda: ${wheelAmt(r.amount / 100)}. Żetony są już na Twoim saldzie.`, cls: 'ok' };
      settle(r.user);
      paint();
      giftCoins(ptOf($('.fw-hub', host)), r.amount);
      Sound.play('bonus');
    }

    /** Po błędzie pytamy serwer o stan konta, zamiast kręcić w ciemno: zapis mógł się udać mimo zerwanego połączenia. */
    async function check(err) {
      if (!host.isConnected) return;
      busy = true; paint();
      let me = null;
      if (state.user) try { me = (await api('/me')).user; } catch { /* nadal bez połączenia */ }
      if (!host.isConnected) return;
      busy = false; lost = false; note = null;
      if (!state.user) { toast(err.message, 'err'); paint(); return; }
      if (!me) {
        lost = true;
        note = { text: 'Brak połączenia z serwerem. Nie wiadomo, czy kręcenie się zapisało. Sprawdź ponownie, gdy wróci internet.', cls: 'err' };
      } else {
        setUser(me);
        const mine = me.wheel && me.wheel.waitMs > 0 && me.wheel.readyAt - DAY > startedAt - 5000;   // zapisane po kliknięciu
        if (me.wheel?.waitMs > 0) rest(fieldOf(me.wheel.last));
        if (!err.unclear) note = { text: err.message, cls: 'err' };
        else if (mine) note = { text: `Połączenie się zerwało, ale kręcenie się zapisało. Nagroda: ${wheelAmt(me.wheel.last / 100)}, żetony są już na Twoim saldzie.`, cls: 'ok' };
        else if (!(me.wheel?.waitMs > 0)) note = { text: 'Połączenie się zerwało i kręcenie się nie zapisało. Możesz zakręcić jeszcze raz.', cls: 'err' };
      }
      paint();
    }

    btn.onclick = () => (!state.user ? authModal('login') : lost ? check({ unclear: true, message: '' }) : spin());
    // co sekundę tylko odliczanie; pełne przemalowanie, gdy kręcenie znów jest dostępne
    let waiting = left() > 0;
    const clock = setInterval(() => {
      if (!host.isConnected) { stop(); return; }
      if (busy || lost || !state.user || state.user.approved === false) return;
      const ms = left();
      if (ms > 0) { waiting = true; $('span', btn).textContent = `Kolejne za ${wheelLeft(ms)}`; }
      else if (waiting) { waiting = false; note = null; paint(); }
    }, 1000);
    const onUser = () => {
      if (!host.isConnected) { stop(); return; }
      if (busy) return;
      if (hit < 0 && left() > 0) rest(fieldOf(state.user.wheel.last));   // wynik doszedł po przerysowaniu strony (np. odebrano bonus w trakcie)
      paint();
    };
    const stop = () => { clearInterval(clock); document.removeEventListener('dk:user', onUser); };
    document.addEventListener('dk:user', onUser);
    onLeave(() => { stop(); cancelAnimationFrame(raf); });

    drawPrizes();
    rest(left() > 0 ? fieldOf(state.user.wheel.last) : -1);
    paint();
  }

  // ───────────────────────── promocje / VIP ─────────────────────────
  function promotionsView(view) {
    const u = state.user;
    const c = state.config;
    const mult = u?.vip.bonusMult ?? 1;
    const card = (k, tag, text, bg) => {
      const base = Number(c[k + 'Bonus'] || 0);
      if (base <= 0 && k === 'daily') return '';
      const b = u?.bonuses?.[k];
      const ready = b && b.availableAt !== null && b.availableAt <= Date.now();
      return `<div class="promo-card" style="${bg}">
        <div style="flex:1;min-width:220px">
          <div class="tag">${tag}</div>
          <h3>${base > 0 ? `${fmt((b ? b.amount : base * 100))} ŻK ${BONUS_EVERY[k]}` : BONUS_NAMES[k] + ' jest obecnie wyłączony'}</h3>
          <p class="muted" style="margin:0 0 16px">${text}${base > 0 && k !== 'hourly' ? ` Podstawa ${fmt(base * 100)} ŻK × mnożnik VIP${u ? ` (Twój: ×${String(mult).replace('.', ',')})` : ''}${u?.prestige ? ` × prestiż (×${pzX(pzMult(u.prestige))})` : ''}.` : base > 0 && u?.prestige ? ` Podstawa ${fmt(base * 100)} ŻK × prestiż (×${pzX(pzMult(u.prestige))}).` : ''}</p>
          ${!u ? '<button class="btn btn-white" data-login style="border-radius:999px">Zaloguj się, aby odebrać</button>'
            : base > 0 ? `<button class="btn btn-green btn-lg" data-bonus="${k}" ${ready && u.approved !== false ? '' : 'disabled'}>${I.gift}${ready ? 'Odbierz bonus' : 'Następny: ' + dateTime(b.availableAt)}</button>` : ''}
        </div>
        <svg class="big-coin" viewBox="0 0 24 24">${coin().replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg>
      </div>`;
    };
    view.innerHTML = `
      <h1 class="page-title">${I.gift}Promocje</h1>
      <div class="card code-card">${codeForm('p-code')}</div>
      <div class="promo-list">
        ${Array.isArray(c.wheelPrizes) ? '<div id="p-wheel"></div>' : ''}
        ${card('hourly', '#BONUS GODZINNY', 'Co godzinę darmowe żetony – ta sama kwota dla każdego gracza.', 'background:radial-gradient(circle at 85% 30%, rgba(255,122,61,.32), transparent 45%), linear-gradient(120deg, #5a1a10, #1c0b0c)')}
        ${card('daily', '#BONUS DZIENNY', 'Wpadaj codziennie i odbieraj darmowe żetony kalcyjne.', '')}
        ${card('weekly', '#BONUS TYGODNIOWY', 'Raz w tygodniu większa porcja żetonów.', 'background:radial-gradient(circle at 85% 30%, rgba(224,38,63,.35), transparent 45%), linear-gradient(120deg, #5a0f22, #1a0810)')}
        ${Number(c.rakebackPct || 0) > 0 ? `<div class="notice rb-moved">${I.wallet}<div><b>Rakeback co tydzień (do ${pctTxt(c.rakebackPct)}% obrotu) jest teraz w Portfelu.</b>
          <button class="btn btn-sm btn-green" data-wallet>${u ? 'Otwórz portfel' : 'Zaloguj się'}</button></div></div>` : ''}
        ${card('monthly', '#BONUS MIESIĘCZNY', 'Największy bonus – raz w miesiącu.', 'background:radial-gradient(circle at 85% 30%, rgba(246,197,68,.35), transparent 45%), linear-gradient(120deg, #6b1530, #1e0a20)')}
        ${window.Ads?.promoCard() || ''}
      </div>
      ${window.Ads?.slot() || ''}
      <div class="section">
        <div class="section-head"><h2>${I.crown}Poziomy VIP</h2></div>
        ${vipTable()}
      </div>`;
    $$('[data-login]', view).forEach((b) => b.addEventListener('click', () => authModal('login')));
    $$('[data-bonus]', view).forEach((b) => b.addEventListener('click', () => claimBonus(b.dataset.bonus, b)));
    $('[data-wallet]', view)?.addEventListener('click', walletModal);
    wheelCard($('#p-wheel', view));
    wireCodeForm(view, 'p-code');
    window.Ads?.bindReward(view, () => { if (location.hash === '#/promotions') promotionsView(view); });
    window.Ads?.fill(view);
  }

  function vipTable() {
    const levels = state.config.vipLevels;
    const cur = state.user?.vip.level;
    const c = state.config;
    const b = (k, l) => (Number(c[k] || 0) > 0 ? fmt(Math.round(Number(c[k]) * l.bonus * 100)) : '–');
    const daily = Number(c.dailyBonus || 0) > 0;
    return `<div class="table-wrap"><table class="tbl vip-tbl"><thead><tr><th>Poziom</th><th class="num">Wymagany obrót</th><th class="num">Mnożnik bonusów</th>
      ${daily ? '<th class="num">Dzienny</th>' : ''}<th class="num">Tygodniowy</th><th class="num">Miesięczny</th></tr></thead><tbody>
      ${levels.map((l) => `<tr class="${l.name === cur ? 'cur' : ''}"><td class="lvl"><b>${esc(l.name)}</b>${l.name === cur ? ' <span class="badge online">Twój poziom</span>' : ''}</td>
        <td class="num" data-l="Wymagany obrót">${amt(l.from * 100)}</td>
        <td class="num" data-l="Mnożnik bonusów">×${String(l.bonus).replace('.', ',')}</td>
        ${daily ? `<td class="num" data-l="Dzienny">${b('dailyBonus', l)}</td>` : ''}<td class="num" data-l="Tygodniowy">${b('weeklyBonus', l)}</td><td class="num" data-l="Miesięczny">${b('monthlyBonus', l)}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted" style="font-size:14px">Poziom rośnie wraz z sumą postawionych żetonów (obrotem) we wszystkich grach. Im wyższy poziom, tym większe bonusy${Number(c.dailyBonus || 0) > 0 ? ' dzienne,' : ''} tygodniowe i miesięczne.</p>`;
  }

  function vipView(view) {
    view.innerHTML = `<h1 class="page-title">${I.crown}Klub VIP</h1>
      ${state.user ? vipCard(state.user) : '<div class="card">Zaloguj się, aby zobaczyć swój postęp.</div>'}
      <div class="section">${vipTable()}</div>
      <div class="section" id="pz-sec">${prestigeCard()}</div>
      ${window.Ads?.slot('section') || ''}`;
    bindPrestige(view);
    window.Ads?.fill(view);
  }

  // ───────────────────────── prestiż ─────────────────────────
  const prestigeCost = () => Math.round(Number(state.config?.prestigeCost ?? 100000) * 100);
  const prestigeReward = (lvl) => Math.round(Number(state.config?.prestigeReward ?? 25000) * 100) * lvl;
  /** Przywileje prestiżu – te same wzory co kasyno.prestige_mult / prestige_bet_mult w bazie. */
  const pzMult = (p) => Math.min(6, 1 + 0.5 * Math.max(0, p || 0));
  const pzBetMult = (p) => Math.min(3, 1 + 0.25 * Math.max(0, p || 0));
  const pzX = (m) => String(Math.round(m * 100) / 100).replace('.', ',');
  /** Próg prestiżu: najwyższy poziom VIP (Władca Piekieł). */
  const pzTop = () => {
    const lv = state.config?.vipLevels || [];
    const t = lv[lv.length - 1];
    return { name: t?.name || 'Władca Piekieł', from: Math.round(Number(t?.from ?? 1000000) * 100) };
  };
  function prestigeCard() {
    const u = state.user, cost = prestigeCost(), lvl = u?.prestige || 0, next = lvl + 1, top = pzTop();
    const reqOk = u && u.wagered >= top.from;
    const can = u && u.approved !== false && reqOk && u.balance >= cost;
    const pct = u ? Math.min(100, (u.wagered / top.from) * 100) : 0;
    const reward = prestigeReward(next);
    const perk = (cur, nxt, label) => `<li>${label}: ${lvl ? `<b>×${pzX(cur)}</b>` : '×1'}${nxt > cur ? ` → <b class="pos">×${pzX(nxt)}</b>` : ' <span class="dim">(maks.)</span>'}</li>`;
    return `<div class="card pz-card">
      <div class="pz-head"><h2>${I.crown}Prestiż</h2>${lvl ? pzBadge(lvl, 'pz-lg') : ''}</div>
      <p class="muted" style="margin:0 0 12px">Prestiż to coś dla najwytrwalszych: dostępny dopiero na najwyższym poziomie VIP – <b>${esc(top.name)}</b> (${fmt(top.from)} ŻK obrotu). Zapłać <b>${fmt(cost)} ŻK</b>, zacznij od zera, a w zamian odbierz nagrodę, stałe przywileje i odznakę przy nicku – widzą ją wszyscy na czacie, w rankingach i przy stołach (${[1, 2, 3, 4, 5].map((n) => pzBadge(n)).join(' ')}).</p>
      ${u ? `<div class="pz-req ${reqOk ? 'ok' : ''}">
        <div class="vip-row"><span>Wymaganie: VIP ${esc(top.name)}</span><span class="pct">${reqOk ? '✓ spełnione' : pct.toFixed(1).replace('.', ',') + '%'}</span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="dim" style="font-size:13px;margin-top:4px">${reqOk ? 'Masz najwyższy poziom VIP – możesz zrobić prestiż.' : `Twój poziom: ${esc(u.vip.level)} · brakuje ${fmt(top.from - u.wagered)} ŻK obrotu.`}</div>
      </div>` : ''}
      <div class="pz-perks">
        <div><b class="gold">${I.gift}Nagroda za prestiż ${next}</b><div class="pz-big">${fmt(reward)} ŻK</div><div class="dim" style="font-size:13px">jednorazowo, rośnie z każdym prestiżem (${fmt(prestigeReward(1))} ŻK × poziom)</div></div>
        <div><b class="gold">${I.crown}Stałe przywileje</b><ul>
          ${perk(pzMult(lvl), pzMult(next), 'Wszystkie bonusy (też godzinny), na dokładkę do VIP')}
          ${perk(pzBetMult(lvl), pzBetMult(next), 'Maksymalna stawka w grach')}
          <li>Odznaka prestiżu ${pzBadge(next)} przy nicku</li></ul></div>
      </div>
      <div class="pz-cols">
        <div><b class="neg">Zeruje się</b><ul><li>łączny obrót i wygrane</li><li>poziom VIP (wracasz do Grzesznika)</li><li>statystyki w profilu (rundy, wygrane, rekordy)</li></ul></div>
        <div><b class="pos">Zostaje</b><ul><li>saldo (minus opłata, plus nagroda)</li><li>przywileje i odznaka prestiżu – na zawsze</li><li>historia gier i transakcji, osiągnięcia, wygrane wyzwania</li><li>żetony specjalne, pozycje w grach</li></ul></div>
      </div>
      ${!u ? '<button class="btn btn-blue" data-login>Zaloguj się</button>'
        : `<button class="btn btn-gold" id="pz-go" ${can ? '' : 'disabled'}>${I.crown}${lvl ? `Prestiż ${next}` : 'Zrób prestiż'} · ${fmt(cost)} ŻK</button>
           ${!reqOk ? `<div class="dim" style="font-size:13px;margin-top:8px">Najpierw zdobądź poziom VIP ${esc(top.name)}.</div>`
             : u.balance < cost ? `<div class="dim" style="font-size:13px;margin-top:8px">Brakuje Ci ${fmt(cost - u.balance)} ŻK na opłatę.</div>` : ''}
           ${lvl ? `<div class="dim" style="font-size:13px;margin-top:8px">Twój prestiż: ${lvl} · bonusy ×${pzX(pzMult(lvl))} · maks. stawka ×${pzX(pzBetMult(lvl))}${u.prestigeAt ? ` · ostatni ${dateTime(u.prestigeAt)}` : ''}</div>` : ''}`}
    </div>`;
  }
  function bindPrestige(view) {
    $$('[data-login]', $('#pz-sec', view)).forEach((b) => (b.onclick = () => authModal('login')));
    const b = $('#pz-go', view);
    if (!b) return;
    b.onclick = () => {
      const u = state.user, cost = prestigeCost(), next = (u.prestige || 0) + 1;
      openModal({
        title: `Prestiż ${next}`, icon: I.crown,
        body: `<p style="margin-top:0">Na pewno? Zapłacisz <b>${fmt(cost)} ŻK</b>, a Twój obrót, poziom VIP (${esc(u.vip.level)} → Grzesznik) i statystyki wyzerują się. <b>Tego nie da się cofnąć.</b></p>
          <p class="muted">W zamian dostaniesz <b class="pos">${fmt(prestigeReward(next))} ŻK</b> nagrody, bonusy ×${pzX(pzMult(next))}, maksymalną stawkę ×${pzX(pzBetMult(next))} i odznakę ${pzBadge(next)} przy nicku.</p>
          <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;margin-top:16px"><button class="btn btn-ghost" id="pz-no">Anuluj</button><button class="btn btn-gold" id="pz-yes">${I.crown}Tak, robię prestiż</button></div>`,
        onMount: (m, close) => {
          $('#pz-no', m).onclick = close;
          $('#pz-yes', m).onclick = async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            try {
              const r = await api('/prestige', {});
              close();
              setUser(r.user);
              toast(`Prestiż ${r.prestige}! ${r.reward ? `+${fmt(r.reward)} ŻK nagrody, ` : ''}bonusy ×${pzX(pzMult(r.prestige))}, maks. stawka ×${pzX(pzBetMult(r.prestige))}.`, 'ok');
              await pzLoad(true);
              if (location.hash === '#/vip') vipView(view);
            } catch (ex) { btn.disabled = false; toast(ex.message, 'err'); }
          };
        },
      });
    };
  }


  // ───────────────────────── ranking ─────────────────────────
  function leaderboardView(view) {
    view.innerHTML = `<h1 class="page-title">${I.trophy}TOP wygrane</h1>
      <div class="tabs lb-tabs" id="lb-tabs">
        <button data-t="biggestWins" class="active">Największe wygrane</button>
        <button data-t="topMultipliers">Najwyższe mnożniki</button>
        <button data-t="richest">Najbogatsi</button>
      </div>
      <div id="lb-body"><div class="empty">Ładowanie…</div></div>`;
    const wall = loginWall('Ranking');
    if (wall) { $('#lb-tabs').remove(); $('#lb-body').innerHTML = wall; return; }
    let data = null;
    let tab = 'biggestWins';
    const draw = () => {
      if (!data) return;
      const rows = data[tab];
      const rk = (i) => `<span class="rank ${i < 3 ? 'r' + (i + 1) : ''}">${i + 1}</span>`;
      let html;
      if (!rows.length) html = '<div class="empty">Brak danych — zagraj, żeby trafić do rankingu!</div>';
      else if (tab === 'richest') {
        html = `<table class="tbl tbl-cards lb-cards"><thead><tr><th>#</th><th>Gracz</th><th class="num">Saldo</th><th class="num">Obrót</th></tr></thead><tbody>
          ${rows.map((r, i) => `<tr><td class="c-rk">${rk(i)}</td><td class="c-a"><button type="button" class="plink" data-user="${esc(r.username)}">${ava(r.username, r.av, 'ava-xs')}${nk(r.username)}</button></td><td class="num c-b">${amt(r.balance)}</td><td class="num c-c" data-l="Obrót">${amt(r.wagered)}</td></tr>`).join('')}</tbody></table>`;
      } else {
        html = `<table class="tbl tbl-cards lb-cards"><thead><tr><th>#</th><th>Gracz</th><th>Gra</th><th class="num">Stawka</th><th class="num">Mnożnik</th><th class="num" title="Wypłata minus stawka">Zysk</th><th>Kiedy</th></tr></thead><tbody>
          ${rows.map((r, i) => `<tr><td class="c-rk">${rk(i)}</td><td class="c-a"><button type="button" class="plink" data-user="${esc(r.username)}">${ava(r.username, r.av, 'ava-xs')}${nk(r.username)}</button></td><td class="c-g">${esc(gameName(r.game))}</td>
            <td class="num c-c" data-l="Stawka">${amt(r.bet)}</td><td class="num c-x">${x2(r.payout / r.bet)}</td>
            <td class="num pos c-b">+${fmt(r.payout - r.bet)}</td><td class="muted c-t">${ago(r.created_at)}</td></tr>`).join('')}</tbody></table>`;
      }
      $('#lb-body').innerHTML = `<div class="table-wrap">${html}</div>`;
    };
    $$('#lb-tabs button').forEach((b) => (b.onclick = () => {
      tab = b.dataset.t;
      $$('#lb-tabs button').forEach((x) => x.classList.toggle('active', x === b));
      draw();
    }));
    api('/leaderboard').then((d) => { data = d; draw(); }).catch((e) => toast(e.message, 'err'));
  }

  // ───────────────────────── historia ─────────────────────────
  const xTxt = (x) => `${String(Math.round(Number(x) * 100) / 100).replace('.', ',')}×`;
  const pl2 = (v) => Number(v).toFixed(2).replace('.', ',');
  const BJ_RES = { win: 'Wygrana', blackjack: 'Blackjack', push: 'Remis', lose: 'Przegrana', bust: 'Fura' };
  function betDesc(b) {
    const d = b.details || {};
    if (b.game === 'roulette' || b.game === 'live_roulette') return `<div class="bd-head">Wypadło ${numChip(d.number)}</div>${Games.rouletteDetails(d)}`;
    if (b.game === 'nvp') return `${d.side === 'chybice' ? 'Chybice' : 'Drezdenko'} · ${d.buy ? `kupiona bitka · ${xTxt(Number(d.x) / (Number(d.price) || 100))} ceny` : `${xTxt(d.x)} stawki`}${d.freeSpins && !d.buy ? ` · bitka ${d.freeSpins} spinów` : ''}${d.battles ? ` · walk: ${d.battles}` : ''}`;
    if (b.game === 'zule') return `${d.buy ? `kupiony bonus · ${xTxt(Number(d.x) / 100)} ceny` : `${xTxt(d.x)} stawki`}${d.freeSpins ? ` · ${d.freeSpins} spinów, mnożnik ×${d.fsMult}` : ''}`;
    if (b.game === 'cross') {
      const N = { easy: 'Łatwy', medium: 'Średni', hard: 'Trudny', expert: 'Ekspert' };
      return `${N[d.difficulty] ?? d.difficulty} · ${b.payout > 0 ? `przebyte pasy: ${d.step}/${d.lanes} · ${xTxt(d.multiplier)}` : `wózek na pasie ${d.step}/${d.lanes}`}`;
    }
    if (b.game === 'spin') return `Stół #${d.table} · mnożnik <b>×${d.mult}</b> · <b>${d.place}. miejsce</b>${d.hands ? ` · rozdań: ${d.hands}` : ''}`;
    if (b.game === 'drill') {
      const N = ['Płomień', 'Kryształ', 'Czaszka'];
      return `${N[d.pick] ?? 'Wiertło'}: <b>${xTxt(d.result)}</b> · cel ${xTxt(d.target)}${Array.isArray(d.results) ? ` <span class="dim">(${d.results.map(xTxt).join(' / ')})</span>` : ''}`;
    }
    if (b.game === 'forge') {
      const T = { 1: 'Żar', 2: 'Płomień', 3: 'Inferno' }, price = { zar: 64, inferno: 330 }[d.buy];
      return `${price ? `kupiony ${T[d.tier]} · ${xTxt(Number(d.x) / price)} ceny` : `${xTxt(d.x)} stawki`}${d.freeSpins && !price ? ` · bonus ${T[d.tier]}, ${d.freeSpins} spinów` : d.freeSpins ? ` · ${d.freeSpins} spinów` : ''}`;
    }
    if (b.game === 'coinpush') {
      const nm = { fire: 'płomień', gem: 'diament', cup: 'puchar', skull: 'czaszka' };
      const k = Number(d.coins) || 0;
      return `Moneta ${d.tier} ŻK · ${k ? `spadło ${k} ${k === 1 ? 'moneta' : k < 5 ? 'monety' : 'monet'}` : 'nic nie spadło'}${(d.items || []).length ? ` · nagrody: ${d.items.map((t) => nm[t] || t).join(', ')}` : ''}${d.jackpot ? ` · <b class="pos">JACKPOT ${fmt(d.jackpot)} ŻK</b>` : ''}`;
    }
    if (b.game === 'plinko') return `${esc(Games.PLINKO_RISKS[d.risk]?.name ?? d.risk)} · ${d.rows} rzędów · ${Number(d.multiplier).toLocaleString('pl-PL')}×`;
    if (b.game === 'dice') return `Wynik ${pl2(d.roll)} (${d.mode === 'under' ? '&lt;' : '&gt;'} ${pl2(d.target)})`;
    if (b.game === 'ustawka3d') { const N = ['Bałuty', 'Widzew']; return `Postawiono na ${N[d.side] ?? '?'} · wygrywa <b>${N[d.winner] ?? '?'}</b>`; }
    if (b.game === 'slots') return (d.line || []).map((s) => Games.symbolHtml(s)).join(' ');
    if (b.game === 'baccarat') return `${{ P: 'Gracz', B: 'Bankier', T: 'Remis' }[d.winner] ?? ''} ${d.pt}:${d.bt} · but #${d.shoe}`;
    if (b.game === 'blackjack' || b.game === 'live_blackjack') return (d.hands || []).map((h) => BJ_RES[h.result] ?? esc(h.result)).join(', ');
    if (b.game === 'mines') return `${d.mines} ${d.mines === 1 ? 'mina' : d.mines < 5 ? 'miny' : 'min'} · ${d.safe} ${d.safe === 1 ? 'kryształ' : d.safe > 1 && d.safe < 5 ? 'kryształy' : 'kryształów'}${d.hit !== null && d.hit !== undefined ? ' · trafiona bomba' : ''}`;
    if (b.game === 'tower') return `${esc(Games.TOWER_DIFFS[d.difficulty]?.name ?? d.difficulty)} · piętro ${d.level}/9${b.payout === 0 ? ' · czaszka' : ''}`;
    if (b.game === 'stock' || b.game === 'stock24') {
      if (d.crashTick !== undefined) return d.cashout ? `Sprzedaż przy ${x2(d.cashout)}` : 'Krach przed sprzedażą';
      const n = (v) => Number(v).toFixed(2).replace('.', ',');
      if (d.round !== undefined) {
        const t = (x) => (Number(x) >= 60 ? `${Math.floor(x / 60)} min ${Math.round(x % 60)} s` : `${String(x).replace('.', ',')} s`);
        if (d.crash !== undefined) return `Runda #${d.round} · kupno ${n(d.buy)} · <b class="neg">krach</b> po ${t(d.sec)} przy ${n(d.crash)}`;
        return `Runda #${d.round} · kupno ${n(d.buy)} → sprzedaż ${n(d.sell)}${Number(d.part) < 1 ? ' (połowa)' : ''} po ${t(d.sec)}${d.auto === 'tp' ? ' · auto-sprzedaż (zysk)' : d.auto === 'sl' ? ' · auto-sprzedaż (strata)' : ''}`;
      }
      const held = Number(d.held) < 60 ? `${d.held} s` : d.held < 3600 ? `${Math.floor(d.held / 60)} min ${d.held % 60} s` : `${Math.floor(d.held / 3600)} h ${Math.floor((d.held % 3600) / 60)} min`;
      const auto = d.auto === 'tp' ? ' · auto-sprzedaż (zysk)' : d.auto === 'sl' ? ' · auto-sprzedaż (strata)' : d.auto === 'liq' ? ' · <b class="neg">likwidacja</b>' : '';
      if (d.sym) {
        const part = Number(d.part) < 1 ? ` (${Math.round(d.part * 100)}%)` : '';
        return d.side === 'short' ? `<b>${esc(d.sym)}</b> na spadek · sprzedaż ${n(d.buy)} → odkupienie ${n(d.sell)}${part} · ${held}${auto}`
          : `<b>${esc(d.sym)}</b> · kupno ${n(d.buy)} → sprzedaż ${n(d.sell)}${part} · ${held}${auto}`;
      }
      return `Kupno ${n(d.buy)} → sprzedaż ${n(d.sell)} · trzymane ${held}${auto}`;
    }
    if (b.game === 'race' && Array.isArray(d.order)) {
      const N = ['', 'Kościogrzmot', 'Popielec', 'Łańcuchowy', 'Zaraza', 'Mróz z Dna', 'Trzynoga'];
      const T = { win: 'zwycięzca', place: 'pierwsza dwójka', exacta: 'kolejność 1-2' };
      const bets = (d.bets || []).map((x) => `${T[x.type] ?? x.type}: <b>${x.type === 'exacta' ? `${x.h1}-${x.h2}` : `${x.h1}. ${N[x.h1] ?? ''}`}</b> ${xTxt(x.mult)}${x.payout > 0 ? ' ✓' : ''}`);
      return `Meta: ${d.order.slice(0, 3).map((h, i) => `${i + 1}. ${N[h] ?? h}`).join(' · ')}${bets.length ? '<br>' + bets.join(' · ') : ''}`;
    }
    if (b.game === 'crash') return `Wybuch ${x2(d.crash)} · ${d.cashout ? `wypłata ${x2(d.cashout)}` : 'bez wypłaty'}`;
    return '';
  }
  const TX_TYPES = { admin: 'Administrator', bonus: 'Bonus', start: 'Powitalne', loan: 'Kredyt', repay: 'Spłata kredytu', tokens: 'Żetony specjalne', bet: 'Zakład', win: 'Wygrana', refund: 'Zwrot zakładu', code: 'Kod promocyjny', prestige: 'Prestiż', ad: 'Reklama', achievement: 'Osiągnięcie' };

  function historyView(view) {
    if (!requireLogin()) { view.innerHTML = '<div class="card">Zaloguj się, aby zobaczyć historię.</div>'; return; }
    view.innerHTML = `<h1 class="page-title">${I.history}Historia gier</h1><div id="h-body"><div class="empty">Ładowanie…</div></div>`;
    api('/history').then(({ bets, transactions }) => {
      $('#h-body').innerHTML = `
        <div class="table-wrap">${bets.length ? `<table class="tbl tbl-cards h-cards"><thead><tr><th>Gra</th><th>Wynik</th><th class="num">Stawka</th><th class="num" title="Wszystkie wypłaty ÷ wszystkie stawki w tej rundzie">Mnożnik łączny</th><th class="num">Zysk</th><th>Kiedy</th></tr></thead><tbody>
          ${bets.map((b) => `<tr><td class="c-a"><b>${esc(gameName(b.game))}</b></td><td class="c-d">${betDesc(b)}${window.fairLink ? window.fairLink(b) : ''}</td><td class="num c-1" data-l="Stawka">${amt(b.bet)}</td>
            <td class="num c-2" data-l="Mnożnik">${x2(b.payout / b.bet)}</td>
            <td class="num c-b ${b.payout - b.bet >= 0 ? 'pos' : 'neg'}">${b.payout - b.bet >= 0 ? '+' : ''}${fmt(b.payout - b.bet)}</td>
            <td class="muted c-3" data-l="Kiedy">${dateTime(b.created_at)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nie rozegrałeś jeszcze żadnej gry.</div>'}</div>
        <div class="section"><div class="section-head"><h2>${I.wallet}Wpłaty i korekty salda</h2></div>
          <div class="table-wrap">${transactions.length ? `<table class="tbl tbl-cards h-cards"><thead><tr><th>Typ</th><th>Opis</th><th class="num">Kwota</th><th class="num">Saldo po</th><th>Kiedy</th></tr></thead><tbody>
          ${transactions.map((t) => `<tr><td class="c-a"><b>${TX_TYPES[t.type] ?? esc(t.type)}</b></td><td class="muted c-d">${esc(t.note ?? '')}</td>
            <td class="num c-b ${t.amount >= 0 ? 'pos' : 'neg'}">${t.amount >= 0 ? '+' : ''}${fmt(t.amount)}</td>
            <td class="num c-1" data-l="Saldo po">${amt(t.balance_after)}</td><td class="muted c-3" data-l="Kiedy">${dateTime(t.created_at)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Brak wpisów.</div>'}</div></div>`;
    }).catch((e) => toast(e.message, 'err'));
  }

  // ───────────────────────── avatary ─────────────────────────
  // W HTML wstawiamy <span class="ava" data-av="nick" data-av-v="wersja">L</span> (pierwsza litera na kolorowym tle).
  // Obrazki dociągamy hurtem (dk_avatars) i trzymamy w pamięci według wersji – czat ani rankingi nie wożą zdjęć.
  const AV = new Map();      // nick (małymi) -> { v, data }
  const avWant = new Map();  // nick -> najnowsza wersja, o którą trzeba zapytać
  let avTimer = 0;
  const AV_COLS = ['#7c0f2c', '#a3122f', '#8a2a4a', '#b45309', '#6b21a8', '#0f6e47', '#9d174d', '#c2410c', '#5b2333', '#7a4a0c'];
  const avColor = (name) => { let h = 7; for (const c of String(name)) h = (h * 31 + c.codePointAt(0)) >>> 0; return AV_COLS[h % AV_COLS.length]; };
  function ava(name, v = 0, cls = '') {
    name = String(name ?? '?');
    return `<span class="ava ${cls}" data-av="${esc(name)}" data-av-v="${Number(v) || 0}" style="--ac:${avColor(name)}" aria-hidden="true">${esc(([...name][0] || '?').toUpperCase())}</span>`;
  }
  function avPaint(el) {
    const v = Number(el.dataset.avV) || 0, c = AV.get(el.dataset.av.toLowerCase());
    if (v && !(c && c.v >= v)) return false;
    const data = v ? c.data : null;
    el.style.backgroundImage = data ? `url("${data}")` : '';
    el.classList.toggle('img', !!data);
    return true;
  }
  function avScan(root) {
    const els = root.classList?.contains('ava') ? [root] : root.querySelectorAll ? root.querySelectorAll('.ava[data-av]') : [];
    for (const el of els) if (!avPaint(el)) avWant.set(el.dataset.av, Math.max(avWant.get(el.dataset.av) || 0, Number(el.dataset.avV) || 0));
    if (avWant.size && !avTimer) avTimer = setTimeout(avFetch, 40);
  }
  async function avFetch() {
    const batch = [...avWant].slice(0, 40);
    batch.forEach(([n]) => avWant.delete(n));
    try {
      const r = await api('/avatars', { names: batch.map(([n]) => n) });
      for (const [n, a] of Object.entries(r || {})) AV.set(n.toLowerCase(), a);
    } catch { /* bez obrazków – zostają literki */ }
    // gracz bez avatara (np. usunięty w międzyczasie) – nie pytamy ciągle o to samo
    for (const [n, v] of batch) { const c = AV.get(n.toLowerCase()); if (!c || c.v < v) AV.set(n.toLowerCase(), { v, data: c?.data ?? null }); }
    document.querySelectorAll('.ava[data-av]').forEach(avPaint);
    avTimer = avWant.size ? setTimeout(avFetch, 40) : 0;
  }
  /** Zapisuje w pamięci świeżo ustawiony własny avatar (bez pytania serwera). */
  function avPut(name, v, data) { AV.set(String(name).toLowerCase(), { v: Number(v) || 0, data }); document.querySelectorAll('.ava[data-av]').forEach(avPaint); }
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.classList.contains('ava') || n.getElementsByClassName('ava').length)) avScan(n);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ───────────────────────── znaczki przy nicku: prestiż i wyróżniona odznaka ─────────────────────────
  // nk(nick) = nick + puste znaczniki <i class="pz"> (prestiż) i <i class="nb"> (odznaka); dane wszystkich graczy jedną listą (dk_nick_marks).
  let PZ = new Map(), pzAt = 0, pzBusy = false;
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const pzLabel = (n) => ROMAN[n] || String(n);
  /** Odznaka prestiżu w HTML (np. na stronie VIP) – n = poziom prestiżu. */
  function pzBadge(n, cls = '') {
    n = Number(n) || 0;
    if (n <= 0) return '';
    return `<i class="pz on ${cls}" data-l="${Math.min(n, 5)}" title="Prestiż ${n}">${I.crown}${pzLabel(n)}</i>`;
  }
  function nk(name) {
    const s = esc(String(name ?? ''));
    return `${s}<i class="nb" data-nb="${s}"></i><i class="pz" data-pz="${s}"></i>`;
  }
  function pzPaint(el) {
    const m = PZ.get(el.dataset.pz.toLowerCase()), n = m?.p || 0;
    if (Number(el.dataset.n || 0) === n) return;
    el.dataset.n = n;
    el.classList.toggle('on', n > 0);
    el.dataset.l = Math.min(n, 5);
    el.title = n ? `Prestiż ${n}` : '';
    el.innerHTML = n ? `${I.crown}${pzLabel(n)}` : '';
  }
  function nbPaint(el) {
    const m = PZ.get(el.dataset.nb.toLowerCase()), b = m?.b || '';
    if ((el.dataset.b || '') === b) return;
    el.dataset.b = b;
    el.classList.toggle('on', !!b);
    el.title = b ? `Odznaka: ${m.bn}` : '';
    el.textContent = b;
  }
  const paintAll = () => { document.querySelectorAll('.pz[data-pz]').forEach(pzPaint); document.querySelectorAll('.nb[data-nb]').forEach(nbPaint); };
  async function pzLoad(force = false) {
    if (pzBusy || !state.user || (!force && Date.now() - pzAt < 120000)) return;
    pzBusy = true; pzAt = Date.now();
    try {
      const r = await api('/nickmarks');
      PZ = new Map(Object.entries(r || {}).map(([k, v]) => [k.toLowerCase(), v || {}]));
    } catch { /* bez znaczków */ }
    pzBusy = false;
    paintAll();
  }
  /** Ustawia od razu własną odznakę (po wybraniu na stronie osiągnięć). */
  function nbSet(name, icon, title) {
    const k = String(name).toLowerCase(), m = { ...(PZ.get(k) || {}) };
    m.b = icon || null; m.bn = title || '';
    PZ.set(k, m);
    paintAll();
  }
  new MutationObserver((list) => {
    let any = false;
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      const els = (n.matches('.pz[data-pz], .nb[data-nb]')) ? [n] : n.querySelectorAll('.pz[data-pz], .nb[data-nb]');
      for (const el of els) { if (el.dataset.pz !== undefined) pzPaint(el); else nbPaint(el); any = true; }
    }
    if (any) pzLoad();
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ───────────────────────── profil ─────────────────────────
  /** Ustawienia efektów (silnik js/fx/, zapis na tym urządzeniu): poziom efektów i szybkie animacje. */
  function fxSettingsHtml() {
    if (typeof FX === 'undefined') return '';
    return `<div class="section"><div class="section-head"><h2>${I.star}Efekty i animacje</h2></div>
      <div class="card fx-set">
        <div class="field" style="margin:0"><label>Efekty wygranych</label>
          <div class="seg" id="pf-fx"><button type="button" data-l="full">Pełne</button><button type="button" data-l="lite">Lekkie</button><button type="button" data-l="off">Wyłączone</button></div></div>
        <label class="check"><input type="checkbox" id="pf-turbo"> Szybkie animacje <span class="dim">(ok. 3× krótsze)</span></label>
        <p class="dim" style="font-size:13px;margin:0" id="pf-fx-note"></p>
      </div></div>`;
  }
  function wireFxSettings(view) {
    const seg = $('#pf-fx', view), turbo = $('#pf-turbo', view), note = $('#pf-fx-note', view);
    if (!seg) return;
    const NOTE = {
      full: 'Monety, fajerwerki, wybuchy, wstrząsy i błyski przy wygranych.',
      lite: 'Mniej cząsteczek, bez wstrząsów i błysków – spokojniej dla oczu i słabszego telefonu.',
      off: 'Bez efektów – sam wynik i kwota.',
    };
    const btns = [...seg.querySelectorAll('button')];
    const paint = () => {
      const l = FX.level();
      btns.forEach((b) => b.classList.toggle('active', b.dataset.l === l));
      turbo.checked = FX.turbo();
      const sys = matchMedia('(prefers-reduced-motion: reduce)').matches ? ' System ma włączone ograniczanie ruchu – domyślnie „Lekkie”.' : '';
      note.textContent = NOTE[l] + sys + ' Ustawienie dotyczy tego urządzenia.';
    };
    btns.forEach((b) => { b.onclick = () => { FX.setLevel(b.dataset.l); paint(); }; });
    turbo.onchange = () => { FX.setTurbo(turbo.checked); paint(); };
    paint();
  }

  async function profileView(view) {
    if (!requireLogin()) { view.innerHTML = '<div class="card">Zaloguj się, aby zobaczyć profil.</div>'; return; }
    try { const { user } = await api('/me'); if (user) setUser(user); } catch { /* ignoruj */ }
    const u = state.user;
    if (!u) return;
    const profit = u.won - u.wagered;
    view.innerHTML = `<h1 class="page-title pf-title"><button type="button" class="pf-ava" id="pf-ava-big" title="Zmień avatar">${ava(u.username, u.av, 'ava-lg')}<span class="pf-cam">${I.camera}</span></button>${nk(u.username)} ${u.isAdmin ? '<span class="badge admin">Administrator</span>' : ''}</h1>
      <div class="stats-grid">
        <div class="stat"><div class="k">Saldo</div><div class="v">${coin()}${fmt(u.balance)}</div></div>
        <div class="stat"><div class="k">Łączny obrót</div><div class="v">${coin()}${fmt(u.wagered)}</div></div>
        <div class="stat"><div class="k">Łącznie wygrane</div><div class="v">${coin()}${fmt(u.won)}</div></div>
        <div class="stat"><div class="k">Bilans gier</div><div class="v ${profit > 0 ? 'pos' : profit < 0 ? 'neg' : ''}">${profit > 0 ? '+' : ''}${fmt(profit)}</div></div>
      </div>
      <div class="section"><div class="section-head"><h2>${I.star}Odznaki</h2><a class="btn btn-sm" href="#/achievements">Wszystkie</a></div><div id="pf-badges"></div></div>
      <div class="section"><div class="section-head"><h2>${I.crown}Postęp VIP</h2></div>${vipCard(u)}</div>
      ${fxSettingsHtml()}
      <div class="section" style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn" id="pf-ava">${I.camera}${u.av ? 'Zmień avatar' : 'Dodaj avatar'}</button>
        ${u.av ? '<button class="btn btn-ghost" id="pf-ava-del">Usuń avatar</button>' : ''}
        <a class="btn" href="#/stats">${I.list}Statystyki</a>
        <a class="btn" href="#/player?u=${encodeURIComponent(u.username)}">${I.users}Jak widzą mnie inni</a>
        <button class="btn" id="pf-pass">${I.key}Zmień hasło</button>
        <a class="btn" href="#/history">${I.history}Historia gier</a>
        ${u.isAdmin ? `<a class="btn btn-blue" href="#/admin">${I.shield}Panel admina</a>` : ''}
        <button class="btn btn-ghost" id="pf-logout">${I.logout}Wyloguj</button>
      </div>
      <p class="dim" style="font-size:13px">Konto założone ${new Date(u.createdAt).toLocaleDateString('pl-PL')}.</p>`;
    wireFxSettings(view);
    $('#pf-pass').onclick = passwordModal;
    const pick = () => Social.avatarModal(() => profileView(view));
    $('#pf-ava').onclick = pick;
    $('#pf-ava-big').onclick = pick;
    const del = $('#pf-ava-del');
    if (del) del.onclick = async () => {
      if (!(await ask('Usunąć avatar? Zamiast zdjęcia znowu będzie pierwsza litera nicku.', { title: 'Avatar', ok: 'Usuń', danger: true }))) return;
      try { const r = await api('/avatar', { data: null }); setUser(r.user); toast('Avatar usunięty', 'ok'); profileView(view); } catch (e) { toast(e.message, 'err'); }
    };
    if (typeof Social !== 'undefined') Social.badges($('#pf-badges'));
    $('#pf-logout').onclick = logout;
  }

  // ───────────────────────── ekran konfiguracji ─────────────────────────
  function setupView() {
    state.config = { vipLevels: [] };
    renderChrome();
    $('.top-actions')?.remove();
    $('#view').innerHTML = `
      <h1 class="page-title">${I.cog}Pierwsze uruchomienie</h1>
      <div class="card" style="max-width:760px;line-height:1.7">
        <p>Strona działa, ale nie jest jeszcze połączona z bazą danych. Wystarczy to zrobić raz (ok. 5 minut):</p>
        <ol style="padding-left:20px">
          <li>Załóż darmowe konto na <b>supabase.com</b> i utwórz nowy projekt.</li>
          <li>W projekcie otwórz <b>SQL Editor</b> → <b>New query</b>, wklej całą zawartość pliku <code>supabase/schema.sql</code> z repozytorium i kliknij <b>Run</b>.</li>
          <li>Wejdź w <b>Project Settings → API</b> (lub <b>Data API / API Keys</b>) i skopiuj <b>Project URL</b> oraz klucz <b>publishable</b> (dawniej <b>anon public</b>).</li>
          <li>Na GitHubie edytuj plik <code>docs/config.js</code> i wklej te dwie wartości. Zapisz (commit) — po minucie strona się odświeży.</li>
          <li>Wejdź na stronę i załóż konto. <b>Pierwsze konto automatycznie zostaje administratorem.</b></li>
        </ol>
        <p class="muted" style="font-size:14px">Klucz publishable/anon jest publiczny z założenia — można go bezpiecznie trzymać w repozytorium. Nigdy nie wklejaj klucza <b>secret / service_role</b>.</p>
      </div>`;
  }

  // ───────────────────────── start ─────────────────────────
  async function start() {
    route('', homeView);
    route('promotions', promotionsView);
    route('vip', vipView);
    route('leaderboard', leaderboardView);
    route('history', historyView);
    route('profile', profileView);
    if (!configured()) { setupView(); return; }
    // Najpierw rysujemy układ strony i ekran ładowania – strona nigdy nie jest pusta.
    state.config = { vipLevels: [], slotsPaytable: [], minBet: 0.5, maxBet: 1000, registrationOpen: true, dailyBonus: 0 };
    renderChrome();
    $('.top-actions')?.remove();
    $('#view').innerHTML = waitHtml('Łączenie z kasynem…');
    try {
      const [config, me] = await Promise.all([api('/config'), api('/me')]);
      state.config = config;
      state.user = me.user;
    } catch (e) {
      renderChrome();
      $('.top-actions')?.remove();
      $('#view').innerHTML = `<div class="card"><h3>Nie udało się połączyć z bazą danych</h3><p class="muted">${esc(e.message)}</p>
        <button class="btn btn-blue" data-reload>Spróbuj ponownie</button></div>`;
      return;
    }
    let navTimer = 0;
    const walletAtStart = location.hash === '#/wallet';
    if (walletAtStart) history.replaceState(null, '', '#/');
    window.addEventListener('hashchange', () => {
      if (walletLink()) return;
      const view = $('#view');
      clearTimeout(navTimer);
      if (!view.firstElementChild || matchMedia('(prefers-reduced-motion: reduce)').matches) { render(); return; }
      view.classList.remove('view-in'); view.classList.add('view-out');
      navTimer = setTimeout(() => { view.classList.remove('view-out'); render(); }, 220);
    });
    render();
    if (walletAtStart) walletModal(); else maybeWelcome();
    installHint();
    // AdSense wczytujemy od razu, gdy reklamy są włączone – wtedy działa też komunikat o zgodzie na ciasteczka (RODO)
    if (window.Ads?.on()) window.Ads.load();
  }

  return {
    state, I, api, toast, openModal, ask, authModal, walletModal, setUser, showBalance, betUser, revealBalance, requireLogin,
    route, onLeave, render, start, coin, logoSvg, fmt, amt, esc, ago, dateTime, $, $$,
    GAMES, shownGames, gameHidden, gameName, gameOff, loginWall, colorOf, numChip, TX_TYPES, betDesc, BRAND, ava, avPut, nk, pzBadge, nbSet, pzLoad,
  };
})();
