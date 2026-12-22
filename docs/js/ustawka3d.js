/* Ustawka 3D: osobna gra (#/ustawka3d). Ten plik tylko otwiera jej stronę.
   Walka, zakład i grafika są w js/ustawka/view.js i wczytują się dopiero po wejściu do gry. */
(() => {
  const { $, route, onLeave } = App;
  route('ustawka3d', async (view) => {
    view.innerHTML = `<section id="zl-street"><p class="us-wait" role="status">Ładowanie areny…</p></section>
      ${Games.gameFooter('Ustawka 3D', 'ustawka3d')}`;
    const host = $('#zl-street', view);
    let alive = true, dispose = null;
    onLeave(() => { alive = false; dispose?.(); dispose = null; });
    try {
      const { mount } = await import('./ustawka/view.js?v=169');
      if (alive) dispose = mount(host);
    } catch (error) {
      if (!alive) return;
      console.warn('Ustawka 3D', error);
      host.innerHTML = `<div class="us-wait" role="alert"><p>Nie udało się otworzyć areny. Sprawdź połączenie z internetem i to, czy przeglądarka obsługuje WebGL 2 (grafikę 3D).</p>
        <button class="btn btn-blue" data-reload>Spróbuj ponownie</button></div>`;
    }
  });
})();
