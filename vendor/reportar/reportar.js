/* eraReportar 1.0.0 · «Reportar un problema» desde cualquier sistema de ERA hacia la mesa de servicio.
   Se copia sin cambios a cada sistema; los defectos se corrigen aquí y se vuelve a copiar.
   - Sin dirección de la mesa, o con una que no es https, la opción no aparece y nada cambia.
   - Sólo viaja el contexto técnico: sistema, ambiente, versión, nombre de la pantalla, hora y clave del último error. Nunca el
     identificador de un registro, un nombre ni un filtro: de la ruta sólo se toma el primer tramo, y sólo si son letras y guiones. */
window.eraReportar = (function () {
  'use strict';
  var VIGENCIA_ERROR = 15 * 60 * 1000; // un error más viejo ya no explica lo que la persona está viendo
  var LOCALES = ['127.0.0.1', 'localhost'];
  var ultimo = null;

  function anotar(estado, clave) {
    var partes = [estado ? String(estado) : 'red', clave || ''].filter(Boolean).join('-');
    ultimo = { clave: partes.replace(/[^\w.-]/g, '').slice(0, 60), hora: Date.now() };
  }
  function pantalla(ruta) {
    var primero = String(ruta || '').replace(/^[#/]+/, '').split(/[/?&]/)[0];
    return /^[a-záéíóúñ][a-záéíóúñ_-]{0,39}$/i.test(primero) ? primero : '';
  }
  function base(url) {
    var u;
    try { u = new URL(String(url || '')); } catch (e) { return null; }
    var valida = u.protocol === 'https:' || (u.protocol === 'http:' && LOCALES.indexOf(u.hostname) >= 0);
    return valida && !u.username && !u.password ? u.origin + u.pathname.replace(/\/+$/, '') : null;
  }
  /* o = { url, sistema, ambiente, version, pantalla } → la dirección completa, o null si no hay mesa */
  function direccion(o) {
    var b = base(o.url);
    if (!b) return null;
    var p = new URLSearchParams();
    p.set('sistema', o.sistema);
    p.set('ambiente', o.ambiente === 'produccion' ? 'produccion' : 'pruebas');
    if (o.version) p.set('version', String(o.version).slice(0, 40));
    if (pantalla(o.pantalla)) p.set('pantalla', pantalla(o.pantalla));
    p.set('hora', new Date().toISOString().slice(0, 19) + 'Z');
    if (ultimo && ultimo.clave && Date.now() - ultimo.hora < VIGENCIA_ERROR) p.set('error', ultimo.clave);
    return b + '/#/reportar?' + p.toString();
  }
  /* Enseña el enlace si hay mesa. «leer» devuelve el contexto en el momento de pulsar, no el de cuando cargó la página */
  function conectar(enlace, leer) {
    if (!enlace || !direccion(leer())) return false;
    var poner = function () { enlace.href = direccion(leer()); };
    poner();
    enlace.target = '_blank';
    enlace.rel = 'noopener noreferrer';
    ['pointerdown', 'focus', 'click'].forEach(function (t) { enlace.addEventListener(t, poner); });
    enlace.hidden = false;
    return true;
  }
  return { version: '1.0.0', anotar: anotar, direccion: direccion, conectar: conectar };
})();
