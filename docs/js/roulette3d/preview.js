// Izolowany podgląd bez połączenia z serwerem, konta i zakładów.
import { colorOf } from './config.js?v=136';
window.App = { colorOf };
const buttons = document.querySelectorAll('[data-result]');
const output = document.querySelector('output');
const caption = document.querySelector('.w3-caption');
const disable = value => buttons.forEach(b => { b.disabled = value; });
try {
  const wheel = await Roulette3D.mount(document.querySelector('.w3-scene'), { rest: 0 });
  Roulette3D.attachUi(wheel,{ reveal: document.querySelector('.w3-reveal') });
  output.textContent = 'Wybierz wynik testowy, aby obejrzeć animację.';
  disable(false);
  for (const button of buttons) button.onclick = async () => {
    disable(true);
    output.textContent = 'Trwa animacja…';
    caption.parentElement.classList.add('banner');
    caption.classList.add('on');
    const start = performance.now();
    let frames = 0;
    function count() { if (wheel.spinning) { frames++; requestAnimationFrame(count); } }
    try {
      const expected = Number(button.dataset.result);
      requestAnimationFrame(count);
      await wheel.spin(expected,7200);
      const fps = Math.round(frames*1000/(performance.now()-start));
      output.textContent = `Wynik testowy ${expected} · Kieszeń ${wheel.pocketUnderBall()} · ${fps} FPS`;
    } finally {
      caption.parentElement.classList.remove('banner');
      caption.classList.remove('on');
      disable(false);
    }
  };
} catch (error) {
  output.textContent = 'Nie udało się uruchomić podglądu WebGL2.';
  console.error(error);
}
