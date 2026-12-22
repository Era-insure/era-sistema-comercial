/*
 * Movimiento común de ERA (ver ESTANDAR_MOVIMIENTO.md). Expone window.eraMovimiento.
 * Sin dependencias. Funciona con la política de seguridad de contenido de los fronts: sólo usa el CSSOM (element.style).
 * Si el navegador no tiene transiciones de vista o la persona pidió reducir movimiento, el cambio se aplica sin animación
 * (o con el fundido corto que define movimiento.css) y el contenido nunca depende del movimiento.
 */
(function () {
  'use strict';

  function reducido() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function soportaTransiciones() {
    return typeof document.startViewTransition === 'function';
  }

  function resolver(destino) {
    if (!destino) { return null; }
    if (typeof destino === 'function') { return destino(); }
    if (typeof destino === 'string') { return document.querySelector(destino); }
    return destino;
  }

  var cambiando = false;  // verdadero mientras corre el cambio de una transición

  // Corre el cambio y anota que es parte de una transición: un fundido pedido adentro no abre otra.
  function cambiar(actualizar) {
    var fuera = !cambiando;
    cambiando = true;
    try { return actualizar(); } finally { if (fuera) { cambiando = false; } }
  }

  // Abre la transición y atiende los avisos que nadie más escucha. Un error del cambio llega a quien llamó por «finished».
  function abrir(alcance, actualizar) {
    var transicion = alcance.startViewTransition(actualizar);
    transicion.ready.catch(function () {});  // si otra transición la adelanta, sólo se salta la animación
    transicion.updateCallbackDone.catch(function () {});
    return transicion;
  }

  // Fundido cruzado: el contenido cambia en el mismo lugar. Devuelve una promesa que se cumple al terminar.
  // zona (opcional): el elemento, selector o función del contenedor que cambia. Sólo esa zona se funde y el resto de la
  // página sigue recibiendo clics; sin zona, el navegador no entrega clics en toda la página mientras dura el fundido.
  // La zona debe seguir en la página después del cambio y no contener nada con «position: fixed».
  function fundido(actualizar, zona) {
    if (cambiando) {  // ya está dentro de otra transición: es parte de ella
      try { return Promise.resolve(actualizar()); } catch (error) { return Promise.reject(error); }
    }
    if (!soportaTransiciones()) {
      return Promise.resolve().then(actualizar);
    }
    var elemento = resolver(zona);
    var porZona = !!elemento && elemento.isConnected && typeof elemento.startViewTransition === 'function';
    return abrir(porZona ? elemento : document, function () { return cambiar(actualizar); }).finished;
  }

  var limpiarAnterior = null;  // quita los nombres del viaje en curso cuando empieza otro

  // Elemento compartido: el elemento pulsado viaja a su lugar en la vista nueva.
  // origen: el elemento que se pulsó; destino: elemento, selector o función que lo encuentra después de actualizar.
  function compartido(origen, destino, actualizar, nombre) {
    var nombreVista = nombre || 'era-compartido';
    if (!soportaTransiciones() || !origen) {
      return Promise.resolve().then(actualizar);
    }
    if (limpiarAnterior) { limpiarAnterior(); }
    var final = null, vigente = true;
    function limpiar() {
      if (!vigente) { return; }
      vigente = false;
      origen.style.viewTransitionName = '';
      if (final) { final.style.viewTransitionName = ''; }
      if (limpiarAnterior === limpiar) { limpiarAnterior = null; }
    }
    limpiarAnterior = limpiar;
    origen.style.viewTransitionName = nombreVista;
    var transicion = abrir(document, function () {
      if (vigente) { origen.style.viewTransitionName = ''; }
      return Promise.resolve(cambiar(actualizar)).then(function () {
        if (!vigente) { return; }  // otro viaje ya empezó: el nombre es suyo
        final = resolver(destino);
        if (final) { final.style.viewTransitionName = nombreVista; }
      });
    });
    return transicion.finished.then(limpiar, function (error) { limpiar(); throw error; });
  }

  // Ampliación: marca o desmarca un elemento .era-ampliable (el CSS hace la escala y respeta reducir movimiento).
  function ampliar(elemento, activo) {
    if (elemento) { elemento.classList.toggle('era-ampliado', activo !== false); }
  }

  // Ampliación de tira (como un dock): al mover el cursor, cada elemento .era-ampliable crece según su distancia al cursor.
  // Devuelve una función que la quita. Con reducir movimiento no hace nada (el CSS deja todo sin escala).
  function ampliacionDock(contenedor, opciones) {
    if (!contenedor) { return function () {}; }
    var cfg = opciones || {};
    var maxima = cfg.escala || 1.25, alcance = cfg.alcance || 96;
    var elementos = Array.prototype.slice.call(contenedor.querySelectorAll('.era-ampliable'));
    contenedor.classList.add('era-dock');
    function mover(evento) {
      if (reducido()) { return; }
      contenedor.classList.add('era-dock-activo');
      elementos.forEach(function (el) {
        var r = el.getBoundingClientRect();
        var centro = r.left + r.width / 2;
        var cercania = Math.max(0, 1 - Math.abs(evento.clientX - centro) / alcance);
        el.style.setProperty('--era-escala-dock', String(1 + (maxima - 1) * cercania));
      });
    }
    function salir() {
      contenedor.classList.remove('era-dock-activo');
      elementos.forEach(function (el) { el.style.removeProperty('--era-escala-dock'); });
    }
    contenedor.addEventListener('pointermove', mover);
    contenedor.addEventListener('pointerleave', salir);
    return function () {
      contenedor.removeEventListener('pointermove', mover);
      contenedor.removeEventListener('pointerleave', salir);
      salir();
      contenedor.classList.remove('era-dock');
    };
  }

  // Ampliación en gráficas: muestra el valor de la marca bajo el cursor o con el foco (el CSS hace la escala y la atenuación).
  // Cada marca .era-marca lleva en data-etiqueta el id de la etiqueta de su valor y debe poder recibir foco (tabindex="0").
  function ampliacionGrafica(grafica) {
    if (!grafica) { return function () {}; }
    function marcaDe(evento) { return evento.target && evento.target.closest ? evento.target.closest('.era-marca') : null; }
    function mostrar(marca, visible) {
      var id = marca && marca.getAttribute('data-etiqueta');
      var etiqueta = id ? document.getElementById(id) : null;
      if (etiqueta) { etiqueta.classList.toggle('era-visible', visible); }
    }
    function entrar(evento) { var m = marcaDe(evento); if (m) { mostrar(m, true); } }
    function salir(evento) { var m = marcaDe(evento); if (m) { mostrar(m, false); } }
    grafica.addEventListener('pointerover', entrar);
    grafica.addEventListener('pointerout', salir);
    grafica.addEventListener('focusin', entrar);
    grafica.addEventListener('focusout', salir);
    return function () {
      grafica.removeEventListener('pointerover', entrar);
      grafica.removeEventListener('pointerout', salir);
      grafica.removeEventListener('focusin', entrar);
      grafica.removeEventListener('focusout', salir);
    };
  }

  // Desenfoque: muestra u oculta un velo .era-velo detrás de un diálogo o panel.
  function velo(elemento, visible) {
    if (!elemento) { return; }
    elemento.classList.toggle('era-visible', visible !== false);
    elemento.setAttribute('aria-hidden', visible === false ? 'true' : 'false');
  }

  window.eraMovimiento = Object.freeze({
    version: '1.2.0',
    reducido: reducido,
    soportaTransiciones: soportaTransiciones,
    fundido: fundido,
    compartido: compartido,
    ampliar: ampliar,
    ampliacionDock: ampliacionDock,
    ampliacionGrafica: ampliacionGrafica,
    velo: velo
  });
})();
