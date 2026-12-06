/* Start strony. Gdyby skrypt się nie wczytał albo rzucił błędem – pokaż komunikat zamiast pustej strony. */
'use strict';
function dkFail(msg) {
  var v = document.getElementById('view');
  if (v && !v.dataset.ok) {
    v.innerHTML = '<div class="card"><h3>Strona nie uruchomiła się poprawnie</h3><p class="muted">' +
      String(msg).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</p><button class="btn btn-blue" id="dk-reload">Odśwież stronę</button></div>';
    var b = document.getElementById('dk-reload');
    if (b) b.addEventListener('click', function () { location.reload(); });
  }
}
window.addEventListener('error', function (e) { dkFail(e.message || 'Błąd wczytywania pliku'); });
try {
  App.start().then(function () { document.getElementById('view').dataset.ok = '1'; }, function (e) { dkFail(e && e.message); });
} catch (e) {
  dkFail(e && e.message ? e.message : 'Nie wczytano skryptów strony. Odśwież stronę (⌘⇧R).');
}
