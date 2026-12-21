/* Drezdenko kontra Chybice – BITKA (walka mnożników) w scenie 3D.
   Tylko POKAZUJE wynik z serwera: zwycięzca (ev.winner), mnożniki bębnów żuli (ev.fighters) i wynik walki (ev.total).
   Choreografia: zawodnicy wskakują na środek, kamera robi zbliżenie, plansza przygasa; przegrany atakuje (unik),
   zwycięzca trafia – każdy mnożnik przegranego leci do zwycięzcy i się mnoży; ostatni cios = KO w zwolnionym tempie.
   Turbo („Szybkie animacje”) przyspiesza całą oś czasu w sekwencerze i pomija wymianę z unikiem. */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';

const NAME = { D: 'Makulacha', C: 'Binek' };
const OTHER = { D: 'C', C: 'D' };
const HEAD = 1.02;          // wysokość głowy (postać ma wysokość 1)
const fmtX = (v) => `×${String(Math.round(v * 100) / 100).replace('.', ',')}`;
const prod = (a) => a.reduce((x, y) => x * y, 1);

/**
 * S – wnętrze sceny: { F, B, act, project, trackers, hemi, reels, container, reduced, render }
 * ev – zdarzenie 'battle' z sekwencera: { winner, reel, total, start, fighters:[{reel, who, mult}], hits }
 * opts – { turbo, mine (wygrał mój zawodnik), sound(name, v), onBoard() – wpisanie wyniku na planszę }
 */
export function battleTL(S, ev, { turbo = false, mine = true, sound = () => {}, onBoard = () => {} } = {}) {
  const { F, B, act, project, trackers, hemi, reels, container } = S;
  const reduced = !!S.reduced;
  const W = ev.winner, L = OTHER[W];
  // Zmienia się tylko choreografia. Mnożniki i zwycięzca pochodzą ze zdarzenia.
  const variant = !turbo && !reduced ? (S.variant ?? Math.floor(Math.random()*3)) : 0;
  const block = variant === 1;
  const dirW = W === 'D' ? 1 : -1;                                       // w którą stronę bije zwycięzca (D stoi z lewej)
  const chipsW = ev.fighters.filter((f) => f.who === W).map((f) => f.mult);
  const chipsL = ev.fighters.filter((f) => f.who === L).map((f) => f.mult);
  const tl = gsap.timeline();
  const sep = B.narrow ? .535 : .555;                                     // odstęp od środka (wąski ekran – bliżej, większe postacie)

  // ── warstwa DOM: napisy z mnożnikami przy postaciach, komiksowe napisy, gwiazdki ──
  const layer = document.createElement('div');
  layer.className = 'nv-fight';
  layer.setAttribute('aria-live', 'polite');
  container.appendChild(layer);
  const label = (who, chips) => {
    const el = document.createElement('div');
    el.className = `nv-flab ${who === 'D' ? 'drezdenko' : 'chybice'}`;
    el.innerHTML = `<div class="nv-fname">${NAME[who]}</div><div class="nv-fchips">${chips.map((m) => `<b class="nv-fchip">${fmtX(m)}</b>`).join('')}</div>`;
    layer.appendChild(el);
    return el;
  };
  const labW = label(W, chipsW), labL = label(L, chipsL);
  const chipW = labW.querySelector('.nv-fchip'), chipsLEl = [...labL.querySelectorAll('.nv-fchip')];
  const word = (text, cls) => {
    const el = document.createElement('div');
    el.className = `nv-fword ${cls}`;
    el.textContent = text;
    layer.appendChild(el);
    gsap.set(el, { xPercent: -50, yPercent: -50 });
    return el;
  };
  const stars = (n) => Array.from({ length: n }, () => {
    const el = document.createElement('i');
    el.className = 'nv-fstar';
    el.style.opacity = '0';
    layer.appendChild(el);
    return el;
  });

  // pozycje napisów śledzą postacie co klatkę (kamera się porusza)
  const place = (el, p) => gsap.set(el, { x: p.x, y: p.y });       // przez GSAP – składa się ze skalą napisu
  const lift = { y: 0 };
  const track = () => {
    place(labW, project(W, HEAD + lift.y));
    place(labL, project(L, HEAD));
  };

  gsap.set([labW, labL], { opacity: 0, scale: 0.4, xPercent: -50, yPercent: -100 });

  // GSAP steruje też zegarem klipów. Cios i unik kończą się w tej samej
  // klatce co dźwięk nawet przy zmianie turbo lub pominięciu wielu klatek.
  let previous = 0, slowAt = Infinity;
  function advance(at) {
    if (!B.fighting) return;
    const since = Math.max(0, at - slowAt);
    const stop = reduced ? 0 : .065;
    const time = at - Math.min(stop,since) - .7*Math.max(0,Math.min(.7,since-stop));
    if (time <= previous) return;
    F.D.fighter.update(time - previous);
    F.C.fighter.update(time - previous);
    previous = time;
  }
  tl.eventCallback('onUpdate', () => advance(tl.time()));

  let t = 0;
  // ── wejście: plansza przygasa, zawodnicy wskakują na środek, kamera się zbliża ──
  tl.call(() => {
    B.cx = (F.D.X + F.C.X) / 2; B.fighting = true;
    Object.assign(F.D.b, { x: -sep, z: 0, rot: 1.12 }); Object.assign(F.C.b, { x: sep, z: 0, rot: -1.12 });
    container.classList.add('fight-on');
    trackers.add(track);
    sound('countdown'); act(W, 'taunt'); act(L, 'taunt');
  }, null, t);
  tl.to(reels ? reels.view : {}, { fade: 0, duration: 0.45, ease: 'power1.out' }, t);
  tl.to(hemi, { intensity: 0.7, duration: 0.6 }, t);
  tl.to(B, { k: 1, duration: reduced ? 0.45 : 0.9, ease: 'power2.inOut' }, t);
  for (const who of ['D', 'C']) {
    tl.to(F[who].b, { k: 1, duration: 0.7, ease: 'power2.inOut' }, t + 0.05);
    tl.to(F[who].b, { keyframes: [{ y: reduced ? 0.08 : 0.32, duration: 0.35, ease: 'power2.out' }, { y: 0, duration: 0.35, ease: 'power2.in' }] }, t + 0.05);
  }
  tl.to([labW, labL], { opacity: 1, scale: 1, duration: 0.35, ease: 'back.out(2)', stagger: 0.08 }, t + 0.75);
  t += 0.9;
  if (!turbo) {
    if (!reduced) tl.to(B, { orbit: dirW * (variant === 2 ? .23 : -.14), duration: 0.9, ease: 'sine.inOut' }, t - 0.15);
    const go = word('BITKA!', 'go');
    tl.fromTo(go, { opacity: 0, scale: reduced ? 1 : 1.6, x: () => container.clientWidth / 2, y: () => container.clientHeight * 0.116 }, { opacity: 1, scale: 1, duration: 0.3, ease: 'back.out(2)' }, t - 0.3);
    tl.to(go, { opacity: 0, scale: 0.8, duration: 0.22 }, t + 0.08);
  }
  // mnożniki zwycięzcy (jeśli ma kilka bębnów) łączą się w jeden
  let shown = prod(chipsW);
  if (chipsW.length > 1) {
    tl.call(() => { chipW.textContent = fmtX(shown); [...labW.querySelectorAll('.nv-fchip')].slice(1).forEach((c) => { c.style.display = 'none'; }); sound('gem', 3); }, null, t + 0.15);
    tl.fromTo(labW, { scale: 1.35 }, { scale: 1, duration: 0.4, ease: 'back.out(3)', immediateRender: false }, t + 0.15);
    t += 0.45;
  }
  // Piła i rękawice mają różny zasięg. Zbliżenie zależy od rekwizytu oraz rozstawu w kadrze.
  const step = (who) => 2 * sep - (who === 'D' ? 1.219 : .83);
  const strikeYaw = who => who === 'D' ? 1.31 : -1.64;
  const guardYaw = who => who === 'D' ? 1.12 : -1.12;
  const windup = who => who === 'D' && F[who].fighter.kind === 'proc' && !turbo && !reduced ? .16 : 0;
  function attack(who,take) {
    const stride = { dx:(who==='D'?1:-1)*step(who), yaw:guardYaw(who),
      endYaw:strikeYaw(who) };
    act(who,'punch',{fade:.1,variant:take,stride,windup:windup(who)});
  }
  // ── wymiana: przegrany atakuje, zwycięzca robi unik ──
  if (!turbo) {
    const missAt = t;
    tl.call(() => {
      advance(missAt);
      attack(L,variant); sound('click');
    }, null, missAt);
    t += windup(L);
    const defendAt = t;
    tl.call(()=>{ advance(defendAt); act(W,block ? 'block' : 'dodge',{fade:.08,variant}); },null,defendAt);
    const lx0 = L === 'D' ? -sep : sep;
    if (F[L].fighter.kind !== 'proc') tl.to(F[L].b, { keyframes: [{ x: lx0 - dirW * step(L), rot: strikeYaw(L), duration: 0.26, ease: 'power2.out' }, { x: lx0, rot: guardYaw(L), duration: 0.35, ease: 'power1.inOut' }] }, t + 0.08);
    if (!reduced) {
      tl.to(F[W].b, { z: block ? -.05 : variant === 2 ? .21 : -.23, duration: 0.22, ease: 'power2.out' }, t + 0.04);
      tl.to(F[W].b, { z: 0, duration: 0.28, ease: 'sine.inOut' }, t + 0.44);
    }
    const miss = word(block ? 'BLOK!' : 'UNIK!', 'miss');
    tl.fromTo(miss, { opacity: 0, scale: reduced ? 1 : 0.5, x: () => container.clientWidth * (0.5 - dirW * 0.2), y: () => container.clientHeight * 0.91 }, { opacity: 1, scale: 1, duration: 0.2, ease: 'back.out(2)' }, t + 0.3);
    tl.to(miss, { opacity: 0, y: '-=20', duration: 0.3 }, t + 0.75);
    t += 0.85;
  }
  // ── ciosy zwycięzcy: każdy zabiera jeden mnożnik przegranego; ostatni = KO ──
  const wX = W === 'D' ? -sep : sep, lX = L === 'D' ? -sep : sep;
  const hits = chipsL.length ? chipsL : [1];                              // (zawsze są obaj żule, ale na wszelki wypadek)
  const shake = (at, amp) => {
    if (reduced) return;
    tl.to(B, { keyframes: [{ shx: 0.05 * amp, shy: -0.03 * amp, duration: 0.05 }, { shx: -0.04 * amp, shy: 0.02 * amp, duration: 0.06 }, { shx: 0.02 * amp, shy: 0, duration: 0.06 }, { shx: 0, shy: 0, duration: 0.08 }] }, at);
  };
  hits.forEach((m, i) => {
    const last = i === hits.length - 1, start = t, impact = start + windup(W) + 0.34;
    tl.call(() => {
      advance(start);
      attack(W,(variant+i)%3);
      // Powrót do gardy przed kontrą, także po skróconym wejściu turbo.
      act(L,L === 'C' ? 'idle' : 'recover',{fade:.21});
    }, null, t);
    if (F[W].fighter.kind !== 'proc') tl.to(F[W].b, { keyframes: [{ x: wX + dirW * step(W), rot: strikeYaw(W), duration: 0.24, ease: 'power2.out' }, { x: wX, rot: guardYaw(W), duration: 0.4, ease: 'power1.inOut' }] }, t + 0.1);
    if (last && !turbo) {   // zwolnione tempo na nokaut
      slowAt = impact;
      if (!reduced) {
        tl.to(B, { orbit: dirW * (variant === 2 ? -.19 : .21), duration: 1.35, ease: 'sine.inOut' }, impact - 0.38);
        tl.to(B, { focus:1, duration:.32, ease:'sine.inOut' }, impact-.32);
        tl.to(B, { focus:0, duration:.62, ease:'sine.inOut' }, impact+.083);
        tl.to(B, { pull:.12, duration:.79, ease:'sine.inOut' }, impact+.18);
      }
    }
    tl.call(() => {
      advance(impact);
      act(L, last ? 'ko' : 'hit', { fade: 0.075, variant });
      sound('punch', Math.max(2, m));
    }, null, impact);
    // Najpierw odrzut zgodny z kierunkiem ciosu. Potem obrót w głąb
    // sceny, żeby leżąca postać nie wypadła za krawędź pionowego ekranu.
    const recoil = reduced ? 0.04 : last ? 0.18 : 0.1;
    const recoilAt = impact + (last && !turbo && !reduced ? .065 : 0);
    tl.to(F[L].b, { x: lX + dirW * recoil, duration: 0.14, ease: 'power2.out' }, recoilAt);
    if (last) {
      tl.to(F[L].b, { x: lX - dirW * 0.09, rot: -dirW * (B.narrow ? 0.32 : 0.78),
        duration: 0.76, ease: 'sine.inOut' }, recoilAt + 0.14);
    } else {
      tl.to(F[L].b, { x: lX, duration: 0.38, ease: 'power1.inOut' }, recoilAt + 0.14);
    }
    if (!reduced) {
      tl.set(B, { flash: 1 }, impact);
      tl.to(B, { flash: 0, duration: 0.28, ease: 'power2.out' }, impact);
    }
    shake(impact, last ? 1.6 : 0.8);
    if (!reduced) {
      const contact = () => S.contact?.(W) || project(L,.68);
      // Smugi na styku rekwizytu i gardy, pył przy upadku.
      for (const [j,el] of stars(12).entries()) {
        const dust = j>=8, a = j*Math.PI/4;
        el.className = dust ? 'nv-impact-dust' : 'nv-impact-ray';
        tl.fromTo(el,{x:()=>dust ? project(L).x : contact().x,y:()=>dust ? project(L,.03).y : contact().y,
          rotation:a*180/Math.PI,scale:.32,opacity:.9},
          {x:'+='+(dust ? (j-9.5)*39 : Math.cos(a)*63),y:'+='+(dust ? -21 : Math.sin(a)*63),
            duration:dust ? .54 : .31,opacity:0,scale:dust ? 2 : 1,ease:'power2.out',immediateRender:false},
          impact+(dust ? (last ? (turbo ? .87 : 1.425) : .17) : 0));
      }
    }
    if (!reduced && W === 'D') {
      let origin;
      const startPoint = () => origin ??= S.contact?.(W) || project(L,.66);
      for (const [j,spark] of stars(14).entries()) {
        spark.className = 'nv-spark';
        const dx = Math.sin(j*2.4)*(34+j*3), rise = 16+(j*19)%53;
        tl.fromTo(spark,{x:()=>startPoint().x,y:()=>startPoint().y,opacity:1,scale:1,rotation:Math.atan2(-rise,dx)*180/Math.PI},
          {x:()=>startPoint().x+dx,y:()=>startPoint().y-rise,duration:.12+j*.004,ease:'power2.out',immediateRender:false},impact);
        tl.to(spark,{x:'+='+dx*.47,y:'+='+(rise+22),rotation:dx<0?-250:75,opacity:0,scale:.32,
          duration:.22+j*.009,ease:'power1.in'},impact+.12+j*.004);
      }
    }
    // gwiazdki przy głowie trafionego
    stars(reduced ? 0 : last ? 10 : 6).forEach((el, k, all) => {
      const a = (k / all.length) * Math.PI * 2 + i, r = (last ? 70 : 45) + (k % 3) * 12;
      tl.fromTo(el, { opacity: 1, scale: 0.2, rotation: 0, x: () => project(L, 0.86).x, y: () => project(L, 0.86).y },
        { x: `+=${Math.cos(a) * r}`, y: `+=${Math.sin(a) * r}`, scale: 1, rotation: 160, opacity: 0, immediateRender: false, duration: last ? 0.9 : 0.6, ease: 'power2.out' }, impact);
    });
    const w = word(last ? 'KO!' : (W === 'D' ? ['WRRR!', 'BZZZ!', 'WRRUM!'] : ['BUM!', 'ŁUP!', 'TRZASK!'])[i % 3], last ? 'ko' : 'pow');   // Makulacha tnie piłą
    tl.fromTo(w, { opacity: 0, scale: reduced ? 1 : last ? 1.55 : 0.4, rotation: last ? -14 : 8,
      x: () => container.clientWidth * (0.5 + dirW * 0.08), y: () => container.clientHeight * 0.116 },
      { opacity: 1, scale: 1, rotation: last ? -8 : 4, duration: last ? 0.35 : 0.2, ease: last ? 'back.out(1.6)' : 'back.out(3)' }, impact);
    tl.to(w, { opacity: 0, duration: 0.25 }, impact + (last ? 1.5 : 0.5));
    // mnożnik przegranego leci do zwycięzcy i się mnoży
    const fly = impact + 0.12;
    if (last) tl.to(labL, { opacity: 0, duration: 0.22 }, fly + 0.46);
    const chip = chipsLEl[i];
    if (chip) {
      const d = (k) => { const a = chip.getBoundingClientRect(), b = chipW.getBoundingClientRect(); return k === 'x' ? b.left + b.width / 2 - (a.left + a.width / 2) : b.top - a.top; };
      tl.to(chip, { x: () => d('x'), y: () => d('y'), scale: 1.3, duration: 0.45, ease: 'power2.inOut' }, fly);
      tl.set(chip, { opacity: 0 }, fly + 0.46);
    }
    tl.call(() => {
      shown = last ? ev.total : shown * m;                               // ostatni krok: dokładnie wynik z serwera
      chipW.textContent = fmtX(shown);
      sound('gem', 4);
    }, null, fly + 0.46);
    tl.fromTo(labW, { scale: 1.45 }, { scale: 1, duration: 0.45, ease: 'back.out(3)', immediateRender: false }, fly + 0.46);
    t = impact + (last ? 1.25 : 0.55);
  });
  // ── zwycięzca pozuje, przegrany leży ──
  // Zostaw miejsce na podskok (także gdy zwycięzca ma inny klip GLB).
  tl.to(lift, { y: 0.23, duration: 0.28, ease: 'sine.inOut' }, t - 0.56);
  const salute = t - (turbo ? .55 : .22);
  tl.call(() => {
    advance(salute); act(W, 'victory'); labW.classList.add('champ'); sound(mine ? 'win' : 'push');
  }, null, salute);
  t += 1.0;
  // ── powrót: plansza z wynikiem walki, zawodnicy wracają na swoje miejsca ──
  tl.call(() => { advance(t); onBoard(); act(L, 'idle', { fade: 0.5 }); }, null, t);
  tl.to(labW, { opacity: 0, scale: 0.6, duration: 0.25 }, t);
  tl.to(B, { k: 0, orbit: 0, pull: 0, duration: reduced ? 0.35 : 0.7, ease: 'power2.inOut' }, t);
  tl.to(reels ? reels.view : {}, { fade: 1, duration: 0.45 }, t + 0.2);
  tl.to(hemi, { intensity: 1.15, duration: 0.6 }, t);
  for (const who of ['D', 'C']) {
    tl.to(F[who].b, { k: 0, duration: 0.65, ease: 'power2.inOut' }, t + 0.05);
    tl.to(F[who].b, { keyframes: [{ y: reduced ? 0.05 : 0.22, duration: 0.32, ease: 'power2.out' }, { y: 0, duration: 0.33, ease: 'power2.in' }] }, t + 0.05);
  }
  tl.call(() => { container.classList.remove('fight-on'); }, null, t + 0.3);
  tl.call(() => {
    trackers.delete(track); layer.remove();
    advance(t + 0.75); B.fighting = false;
    B.shx = B.shy = B.flash = B.orbit = B.pull = B.focus = 0;
    F.D.b.y = F.C.b.y = 0;
    S.render();
  }, null, t + 0.75);
  return tl;
}
