/* Figuras de la casa, versión 2.1.4 (ver DIRECCION.md). Expone window.casaFiguras. Sin dependencias; si está movimiento.js, lo usa.
   Línea, punto y plano: en Vida una línea es un renglón; en Dynamic un punto es un siniestro; en Comercial un plano es un contrato.
   Funciona con la política de contenido de los cuatro sistemas: no escribe HTML ni atributos style, sólo nodos y CSSOM.
   Cada figura recibe datos y textos ya hechos y devuelve un elemento con sus métodos: aquí no hay reglas de negocio. Se acomodan solas al ancho. */
(function () {
  'use strict';

  function h(etiqueta, props) {
    var el = document.createElement(etiqueta), hijos = Array.prototype.slice.call(arguments, 2);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'vars') Object.keys(v).forEach(function (n) { if (v[n] != null) el.style.setProperty(n, v[n]); });
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    });
    (function meter(lista) {
      lista.forEach(function (c) {
        if (Array.isArray(c)) meter(c);
        else if (c != null && c !== false && c !== '') el.append(c instanceof Node ? c : document.createTextNode(String(c)));
      });
    })(hijos);
    return el;
  }
  var numero = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });
  function suma(l, f) { return l.reduce(function (s, x) { return s + f(x); }, 0); }
  function mayor(l, f) { return l.reduce(function (m, x) { return Math.max(m, f(x)); }, 0); }
  function entre(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lista(nodos) { return Array.prototype.slice.call(nodos); }
  function quieto() { return window.eraMovimiento ? window.eraMovimiento.reducido() : matchMedia('(prefers-reduced-motion:reduce)').matches; }
  /* Avisa cuando cambia el tamaño de una figura, y también la primera vez que se ve. Siempre en el cuadro que sigue: acomodar dentro del aviso cambia otra vez el tamaño, y el navegador lo reporta
     como un error de la página. Se pide también al crearla, así que si ya está puesta se pinta acomodada desde el primer cuadro */
  function alCambiarDeAncho(el, hacer) {
    var cuadro = 0, conLetra = false;
    function acomodar() { var letra = conLetra; cancelAnimationFrame(cuadro); cuadro = 0; conLetra = false; if (el.isConnected && el.clientWidth) hacer(letra); }
    function avisar(letra) { if (letra === true) conLetra = true; if (!cuadro) cuadro = requestAnimationFrame(acomodar); }
    el.casaAcomoda = acomodar;
    avisar();
    new ResizeObserver(avisar).observe(el);
    // La primera vez que alguien entra, la letra de la cifra llega después de la primera medida y ocupa otro ancho: se avisa otra vez, con «letra»
    if (document.fonts) document.fonts.load('700 40px ' + getComputedStyle(document.documentElement).getPropertyValue('--casa-titulos'), '0').then(function () { avisar(true); }, function () {});
  }

  /* ---------- En papel ----------
     La hoja mide menos que la ventana y el navegador no avisa que cambió el ancho: antes de imprimir, cada figura se acomoda a la medida del papel, y al terminar regresa a la suya.
     Las reglas de ventana angosta tampoco van en papel, así que mientras tanto se apagan: lo que se mide es lo que sale */
  var angostas = [];
  function enPapel(si) {
    if (si) lista(document.styleSheets).forEach(function (hoja) {
      var reglas = []; try { reglas = lista(hoja.cssRules); } catch (e) { /* de otro sitio: no se deja leer */ }
      reglas.forEach(function (r) { if (r.media && /^screen and .*max-width/.test(r.media.mediaText)) { angostas.push([r.media, r.media.mediaText]); r.media.mediaText = 'not all'; } });
    });
    else angostas.splice(0).forEach(function (a) { a[0].mediaText = a[1]; });
    document.documentElement.toggleAttribute('data-imprime', si);
    lista(document.querySelectorAll('.casa-figura,.casa-figura *')).forEach(function (el) { if (el.casaAcomoda) el.casaAcomoda(); });
  }
  addEventListener('beforeprint', function () { enPapel(true); });
  addEventListener('afterprint', function () { enPapel(false); });

  /* ---------- La cifra ----------
     Lo blanco del número es la misma hoja: se para en la orilla y parece recortado de ella. Sin conteos: es el bueno desde el primer cuadro.
     AIRE es lo que la letra trae a la izquierda de cada dígito, en milésimas; se quita para que la cifra quede en el margen de la página.
     op: { digitos: cuántos reservar para que no brinque al bajar, dice: texto accesible, alPulsar } */
  var AIRE = { 0: 31, 1: 16, 2: 31, 3: 31, 4: 47, 5: 78, 6: 62, 7: 16, 8: 47, 9: 47, '+': 45 };
  function cifra(texto, op) {
    op = op || {};
    var partes = /^(.*?)(\s?%)?$/.exec(String(texto)), n = op.digitos || partes[1].replace(/\D/g, '').length;
    return h(op.alPulsar ? 'button' : 'b', { type: op.alPulsar ? 'button' : null, class: 'casa-cifra' + (n > 3 ? ' casa-cifra--' + Math.min(6, n) : '') + (op.digitos ? ' casa-cifra--fija' : '') + (/,/.test(partes[1]) ? ' casa-cifra--coma' : ''), 'aria-label': op.dice, onclick: op.alPulsar,
      vars: { '--aire': -(AIRE[partes[1].charAt(0)] || 0) / 1000 + 'em', '--digitos': n } }, partes[1], partes[2] ? h('small', {}, '\u00a0%') : null);
  }

  /* ---------- Globo: el nombre y el dato de la marca señalada ----------
     Renglones separados por salto de línea; el primero va en negritas. Uno solo para toda la página. Va lo más cerca que se pueda de la marca, de preferencia en «lado»,
     sin taparla y sin tapar un título, una cifra ni el nombre de lo de junto: «evitar» son esos elementos. Si no hay lugar libre, queda en su lado.
     Con «solo» no se pasa al otro lado: en la frontera, del otro lado de la orilla querría decir otra cosa */
  var globoEl = null;
  function quitarGlobo() { if (globoEl) globoEl.hidden = true; }
  var TITULOS = '.casa-titulo,.casa-dicho > *,.casa-respuesta .casa-boton,.casa-hoja h2,.casa-seccion-cabeza .casa-nota';
  function decir(texto, r, lado, evitar, solo) {
    if (!globoEl || !globoEl.isConnected) { globoEl = h('div', { class: 'casa-globo', 'aria-hidden': 'true' }); document.body.append(globoEl); }
    if (globoEl.dicho !== texto) { globoEl.dicho = texto; globoEl.replaceChildren.apply(globoEl, texto.split('\n').map(function (t, i) { return h(i ? 'span' : 'b', {}, t); })); }
    globoEl.hidden = false;
    var W = document.documentElement.clientWidth, H = innerHeight, cuerpo = document.querySelector('.casa-cuerpo'), X = Math.max(0, cuerpo ? cuerpo.getBoundingClientRect().left : 0) + 8, g = globoEl.getBoundingClientRect(), // no se mete al menú
      w = g.width, a = g.height, cx = (r.left + r.right - w) / 2, cy = (r.top + r.bottom - a) / 2;
    var no = lista(document.querySelectorAll(TITULOS)).concat(evitar || []).map(function (e) { return e.getBoundingClientRect(); }).filter(function (o) { return o.width && o.bottom > 0 && o.top < H; });
    var lados = [lado].concat(solo ? [] : ['abajo', 'arriba', 'derecha', 'izquierda'].filter(function (s) { return s !== lado; })), mejor = null, menor = Infinity;
    lados.forEach(function (s, k) {
      // Junto a la marca o, si ahí no cabe, pegado a la orilla de lo que no se tapa
      var lejos = [10].concat(no.map(function (o) { return 4 + (s === 'abajo' ? o.bottom - r.bottom : s === 'arriba' ? r.top - o.top : s === 'derecha' ? o.right - r.right : r.left - o.left); }).filter(function (d) { return d > 10 && d < 240; }).sort(function (p, q) { return p - q; }));
      lejos.forEach(function (d) {
        for (var c = -15; c <= 15; c++) {
          var costo = d + Math.abs(c) * 3 + k * 26;
          if (costo >= menor) continue;
          var x = s === 'derecha' ? r.right + d : s === 'izquierda' ? r.left - w - d : cx + c * 16, y = s === 'abajo' ? r.bottom + d : s === 'arriba' ? r.top - a - d : cy + c * 12;
          if (x < X || x + w > W - 8 || y < 4 || y + a > H - 8) continue;
          if (no.some(function (o) { return x < o.right + 3 && x + w > o.left - 3 && y < o.bottom + 3 && y + a > o.top - 3; })) continue;
          menor = costo; mejor = [x, y];
        }
      });
    });
    if (!mejor) mejor = [lado === 'derecha' ? r.right + 12 : lado === 'izquierda' ? r.left - w - 12 : cx, lado === 'abajo' ? r.bottom + 12 : lado === 'arriba' ? r.top - a - 12 : cy];
    globoEl.style.transform = 'translate(' + Math.round(entre(mejor[0], X, W - w - 8)) + 'px,' + Math.round(entre(mejor[1], 4, H - a - 8)) + 'px)';
  }
  addEventListener('scroll', quitarGlobo, { passive: true, capture: true });
  addEventListener('keydown', function (e) { if (e.key === 'Escape') quitarGlobo(); });
  // Para marcas sueltas: basta con ponerles data-globo, y data-lado si no va arriba. «evitar» es un selector dentro de su figura
  function globo(raiz, evitar) {
    var de = function (e) { return e.target && e.target.closest ? e.target.closest('[data-globo]') : null; };
    var poner = function (m) { decir(m.getAttribute('data-globo'), (m.querySelector('b') || m).getBoundingClientRect(), m.getAttribute('data-lado') || 'arriba', evitar ? lista(raiz.closest('.casa-figura').querySelectorAll(evitar)) : []); };
    raiz.addEventListener('pointerover', function (e) { var m = de(e); if (m) poner(m); });
    raiz.addEventListener('pointerout', function (e) { if (de(e)) quitarGlobo(); });
    raiz.addEventListener('focusin', function (e) { var m = de(e); if (m && m.matches(':focus-visible')) poner(m); });
    raiz.addEventListener('focusout', quitarGlobo);
    return raiz;
  }

  /* Muchas marcas, una sola parada del tabulador: las flechas las recorren. «salto» dice cuántas hay por renglón; en negativo si el renglón que sigue queda arriba */
  function conFlechas(grupo, salto) {
    grupo.addEventListener('keydown', function (e) {
      var todas = lista(grupo.children), i = todas.indexOf(document.activeElement), n = todas.length, c = salto ? salto() : 1;
      if (i < 0) return;
      var j = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + c, ArrowUp: i - c, Home: 0, End: n - 1 }[e.key];
      if (j == null) return;
      e.preventDefault();
      if (j < 0 || j >= n) return;
      todas[i].tabIndex = -1; todas[j].tabIndex = 0; todas[j].focus();
    });
    lista(grupo.children).forEach(function (m, i) { m.tabIndex = i ? -1 : 0; });
    return grupo;
  }

  /* ---------- Lupa: la ampliación que sigue al cursor ----------
     La marca señalada se abre hasta «hasta» píxeles y sus vecinas se hacen a un lado, como en la barra de una Mac: ninguna se encima ni cambia de orden, y al salir todo regresa.
     Sólo transformaciones, y nunca sobre lo que es dato (el alto de una línea no se toca). Con «reducir movimiento» nada crece, pero sí se señala y se dice cuál es.
     op: { marcas(): nodos, hasta, redonda: crece también de alto, desde la orilla; fila: sólo se mueven las de su renglón, alSenalar(nodo, rectángulo ya crecido), alMover(): ya se movieron } */
  function lupa(zona, op) {
    var cajas = null, cuadro = 0, x = 0, y = 0, dentro = false, actual = null;
    function medir() {
      cajas = op.marcas().map(function (m) {
        var cx = m.offsetWidth / 2, cy = m.offsetHeight / 2, e = m;
        while (e && e !== zona) { cx += e.offsetLeft; cy += e.offsetTop; e = e.offsetParent; }
        return { m: m, w: m.offsetWidth, h: m.offsetHeight, x: cx, y: cy, grupo: m.parentNode, movida: false };
      });
    }
    function regresar(c) { if (c.movida) { c.m.style.transform = ''; c.m.style.removeProperty('--e'); c.movida = false; } }
    function senalar(c, crece) {
      if (c === actual) return;
      if (actual) actual.m.classList.remove('casa-senalada');
      actual = c;
      zona.classList.toggle('casa-con-lupa', !!c);
      if (!c) { quitarGlobo(); op.alSenalar(null); return; }
      c.m.classList.add('casa-senalada');
      var z = zona.getBoundingClientRect(), r = c.m.getBoundingClientRect(), mas = op.redonda ? c.h * crece : 0, media = c.w * (1 + (op.redonda ? crece : 0)) / 2;
      var arriba = op.redonda ? z.top + c.y - c.h / 2 : r.top, abajo = op.redonda ? z.top + c.y + c.h / 2 : r.bottom;
      op.alSenalar(c.m, { left: z.left + c.x - media, right: z.left + c.x + media, top: arriba - (op.redonda === 'arriba' ? mas : 0), bottom: abajo + (op.redonda === 'abajo' ? mas : 0) });
    }
    function pintar() { cuadro = 0; mover(); if (op.alMover) op.alMover(); }
    function mover() {
      if (!cajas) medir();
      var c = null, menor = Infinity;
      if (dentro) cajas.forEach(function (b) { var dx = b.x - x, dy = op.fila ? b.y - y : 0, d = dx * dx + dy * dy; if (d < menor) { menor = d; c = b; } });
      if (!c || (op.fila && menor > c.w * c.w)) { cajas.forEach(regresar); senalar(null); return; } // en un hueco no se señala nada
      var a = quieto() ? 0 : entre(op.hasta / Math.max(1, c.w) - 1, 0, 4), s = Math.max(4, c.w) * (op.fila ? .8 : 2.4), alcance = s * (op.fila ? 8 : 18);
      var x0 = op.fila ? x - alcance : 0, x1 = op.fila ? x + alcance : zona.clientWidth;
      // Cerca de la orilla hay menos lugar para compensar: se abre menos, para que ninguna vecina quede en nada
      [x - x0, x1 - x].forEach(function (l) { var t = Math.max(.01, Math.min(alcance, l) / s); a = Math.min(a, .85 / (Math.tanh(t) / t - 1 / Math.pow(Math.cosh(t), 2))); });
      var D = a * s;
      senalar(c, a);
      if (!a) { cajas.forEach(regresar); return; }
      cajas.forEach(function (b) {
        var d = b.x - x, lado = Math.min(alcance, d < 0 ? x - x0 : x1 - x);
        if (b !== c && (Math.abs(d) >= lado || (op.fila && (b.grupo !== c.grupo || Math.abs(b.y - c.y) > 1)))) { regresar(b); return; }
        // Crece cerca del cursor y se compensa en el resto del alcance: en la orilla del alcance ya no se mueve nada
        var q = D * Math.tanh(lado / s) / Math.max(1, lado), e = 1 + a / Math.pow(Math.cosh(d / s), 2) - (b === c ? Math.min(q, a / 4) : q), dx = D * Math.tanh(d / s) - q * d;
        if (b === c) dx = entre(dx, x0 - (b.x - b.w * e / 2) - 12, x1 - (b.x + b.w * e / 2));
        b.m.style.transform = 'translateX(' + dx.toFixed(2) + 'px) scale' + (op.redonda ? '(' : 'X(') + e.toFixed(3) + ')';
        b.m.style.setProperty('--e', e.toFixed(3));
        b.movida = true;
      });
    }
    function pedir() { if (!cuadro) cuadro = requestAnimationFrame(pintar); }
    zona.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch') return; var z = zona.getBoundingClientRect(); x = e.clientX - z.left; y = e.clientY - z.top; dentro = true; pedir(); });
    zona.addEventListener('pointerleave', function () { dentro = false; pedir(); });
    zona.addEventListener('focusin', function (e) { if (!e.target.matches(':focus-visible')) return; if (!cajas) medir(); var c = cajas.find(function (b) { return b.m === e.target; }); if (c) { x = c.x; y = c.y; dentro = true; pedir(); } });
    zona.addEventListener('focusout', function () { dentro = false; pedir(); });
    alCambiarDeAncho(zona, function () { cajas = null; });
    return { olvidar: function () { cajas = null; actual = null; }, senalada: function () { return actual && actual.m; } };
  }

  /* ---------- La primera impresión ----------
     La figura se arma una sola vez por carga de la página, en el orden que importa y en 600 milisegundos o menos. El primer clic, la primera tecla o la rueda la terminan:
     nunca retrasa nada. Al volver a la pantalla ya está armada. Con más de 360 marcas se arma por grupos. Si a la mitad la figura se acomoda otra vez, porque llegó la letra, sigue donde iba */
  var armadas = {};
  function armar(clave, marcas, desde) {
    if (!clave) return;
    var ya = clave in armadas ? performance.now() - armadas[clave] : 0;
    if (ya > 600) return;
    if (!ya) armadas[clave] = performance.now();
    if (quieto() || document.hidden || !marcas.length) { armadas[clave] = -Infinity; return; }
    if (marcas.length > 360) marcas = marcas.map(function (m) { return m.parentNode; }).filter(function (m, i, l) { return l.indexOf(m) === i; });
    var cada = Math.min(40, 380 / marcas.length), avisos = ['pointerdown', 'keydown', 'wheel'];
    desde = Object.assign({ offset: 0 }, desde); // un solo cuadro sin lugar se toma como el final, no como el principio
    var pasos = marcas.map(function (m, i) { if (ya && m.getAnimations().length) return null; var p = m.animate([desde], { duration: 220, delay: i * cada, easing: 'cubic-bezier(0,0,0,1)', fill: 'backwards' }); if (ya) p.currentTime = ya; return p; }).filter(Boolean);
    function terminar(e) { if (e && e.type) armadas[clave] = -Infinity; pasos.forEach(function (p) { p.finish(); }); avisos.forEach(function (t) { removeEventListener(t, terminar, true); }); }
    avisos.forEach(function (t) { addEventListener(t, terminar, true); });
    Promise.all(pasos.map(function (p) { return p.finished; })).then(terminar, function () {});
  }

  /* ---------- Menú ----------
     Lleva la marca a la opción actual, hace el riel cuando no hay ancho o la persona lo pide, y al elegir lo pliega aunque el cursor siga encima.
     Devuelve la función que hay que llamar cada vez que cambia la opción actual */
  function menu(el, plegado) {
    var angosto = matchMedia('(min-width:721px) and (max-width:1279px)'), marca = el.querySelector('.casa-menu-marca-actual');
    function acomodar() {
      el.classList.toggle('casa-menu--riel', angosto.matches || !!(plegado && plegado()));
      var actual = el.querySelector('nav [aria-current="page"]');
      if (marca) { marca.hidden = !actual; if (actual) marca.style.setProperty('--casa-y', actual.offsetTop + 'px'); }
    }
    angosto.addEventListener('change', acomodar);
    addEventListener('resize', acomodar);
    el.addEventListener('click', function (e) { if (e.target.closest('.casa-menu-opcion')) el.classList.add('casa-menu--quieto'); });
    el.addEventListener('pointerleave', function () { el.classList.remove('casa-menu--quieto'); });
    el.addEventListener('keydown', function () { el.classList.remove('casa-menu--quieto'); });
    requestAnimationFrame(acomodar);
    return acomodar;
  }

  /* ---------- Vida: los renglones ----------
     Cada línea es un renglón parado en la hoja; la más alta, el de mayor importe. Hueca, falta decidir; llena, se paga; a media altura, pendiente o reserva; al ras, no procede.
     Lo lleno es blanco como la hoja: al decidir, la hoja sube.
     grupos: [{ clave, dice, renglones: [{ estado: 'sin' | 'pago' | 'espera' | 'no', importe, aviso, dice: texto o función }] }]
     op: { nombre, uno: es un solo pago y cada línea es un botón, alPulsar(clave, renglón), alSenalar(clave), armar: nombre de la primera impresión }
     Si no caben a 2.4 píxeles, cada línea junta varios renglones, se llena con los decididos y lo dice.
     Métodos: decidir(clave, renglón, estado, tarda), marcar(clave, renglón) dice en cuál se está, ventana(desde, hasta) dice qué parte se ve en la tabla, resaltar(clave).
     «barra» es lo que cuelga debajo de sus líneas y se agrega a la figura después de ellas: la parte que se ve y, en morado, el renglón en que se está. Lo marcado y lo que se ve se recuerdan:
     si cambia el ancho y las líneas se dibujan otra vez, se ponen de nuevo */
  // Si un importe pasa de dieciséis veces el de la mayoría, llega hasta arriba y se dibuja cortado, y la mayoría queda a la mitad: a escala, los demás quedarían al ras y ya no se leerían
  function topeDe(l) { var o = l.slice().sort(function (a, b) { return a - b; }), n = o.length, casi = o[Math.floor((n - 1) * .9)] || 0, m = o[n - 1] || 1; return casi && m > casi * 16 ? casi * 4 : m; }
  function renglones(grupos, op) {
    var k = 0, total = suma(grupos, function (g) { return g.renglones.length; }), tope = topeDe([].concat.apply([], grupos.map(function (g) { return g.renglones.map(function (r) { return r.importe; }); })));
    var raiz = h('div', { class: 'casa-renglones' + (op.uno ? ' casa-renglones--uno' : ''), role: 'group', 'aria-label': op.nombre });
    var seVe = h('i', { hidden: true }), aquiAbajo = h('b', { hidden: true }), barra = h('div', { class: 'casa-ventana', 'aria-hidden': 'true' }, seVe, aquiAbajo), aqui = null, vista = [0, 0], figura = null;
    var grupoDe = function (clave) { return grupos.find(function (g) { return String(g.clave) === String(clave); }); };
    var cajaDe = function (clave) { return lista(raiz.children).find(function (c) { return c.getAttribute('data-clave') === String(clave); }); };
    function texto(g, i) {
      if (k < 2) return typeof g.renglones[i].dice === 'function' ? g.renglones[i].dice() : g.renglones[i].dice;
      var l = g.renglones.slice(i, i + k), listos = l.filter(function (r) { return r.estado !== 'sin'; }).length;
      return 'Renglones ' + numero.format(i + 1) + ' a ' + numero.format(i + l.length) + '\n' + numero.format(listos) + ' de ' + numero.format(l.length) + ' decididos' + (l.some(function (r) { return r.aviso; }) ? '\nHay avisos' : '');
    }
    function poner(m, g, i) {
      var l = g.renglones.slice(i, i + k), listos = l.filter(function (r) { return r.estado !== 'sin'; }).length;
      m.setAttribute('data-e', k > 1 ? 'junta' : l[0].estado);
      if (k > 1) m.style.setProperty('--lleno', (listos / l.length).toFixed(3));
      if (op.uno) m.setAttribute('aria-label', texto(g, i).replace(/\n/g, ', '));
    }
    function pintar() {
      var f = document.activeElement, foco = f && f !== raiz && raiz.contains(f) ? [f.closest('.casa-pago').getAttribute('data-clave'), Number(f.getAttribute('data-i'))] : null;
      raiz.replaceChildren.apply(raiz, grupos.map(function (g) {
        var l = [];
        for (var i = 0; i < g.renglones.length; i += k) {
          // Con raíz cuadrada los importes chicos también se ven; el importe exacto está en el nombre de cada línea y en la tabla
          var alto = mayor(g.renglones.slice(i, i + k), function (r) { return r.importe; });
          var m = h(op.uno ? 'button' : 'i', { type: op.uno ? 'button' : null, class: 'casa-linea', 'data-i': i, 'data-corta': alto > tope * 1.001, vars: { '--a': Math.min(1, Math.sqrt(alto / tope)).toFixed(4) } },
            g.renglones.slice(i, i + k).some(function (r) { return r.aviso; }) ? h('b', {}) : null);
          poner(m, g, i); l.push(m);
        }
        var caja = h(op.uno ? 'div' : 'button', { type: op.uno ? null : 'button', class: 'casa-pago', 'data-clave': g.clave, 'aria-label': op.uno ? null : g.dice, vars: { '--n': l.length } }, l);
        return op.uno ? conFlechas(caja) : caja;
      }));
      barra.style.setProperty('--n', Math.ceil(total / k));
      ponerAqui(); ponerVista();
      if (foco) (op.uno ? parada(lineaDe(foco[0], foco[1])) : cajaDe(foco[0])).focus({ preventScroll: true });
    }
    function lineaDe(clave, i) { return cajaDe(clave).children[Math.floor(i / k)]; }
    function parada(m) { lista(m.parentNode.children).forEach(function (x) { x.tabIndex = x === m ? 0 : -1; }); return m; } // a dónde llega el tabulador
    // Dónde se está. La señal naranja es sólo del que falta decidir; debajo de la orilla, la marca sale siempre
    function ponerAqui() {
      raiz.querySelectorAll('[data-aqui]').forEach(function (m) { m.removeAttribute('data-aqui'); m.removeAttribute('aria-current'); });
      aquiAbajo.hidden = !aqui || !op.uno;
      if (!aqui) return;
      var m = lineaDe(aqui[0], aqui[1]);
      m.setAttribute('data-aqui', grupoDe(aqui[0]).renglones[aqui[1]].estado === 'sin' ? 'sin' : '');
      if (!op.uno) return;
      m.setAttribute('aria-current', 'true'); aquiAbajo.style.setProperty('--i', Math.floor(aqui[1] / k)); seguir();
      if (!raiz.contains(document.activeElement)) parada(m);
    }
    // Con la lupa la marca va con su línea y crece con ella; si la línea se adelgaza para hacer lugar, la marca no
    function seguir() { var m = aqui && op.uno && lineaDe(aqui[0], aqui[1]); if (m) aquiAbajo.style.transform = 'translateX(-50%) ' + m.style.transform.replace(/scaleX\([^)]*\)/, 'scaleX(' + Math.max(1, m.style.getPropertyValue('--e') || 1) + ')'); }
    function ponerVista() {
      var n = Math.max(1, Math.ceil(total / k)), a = Math.floor(vista[0] / k), b = Math.ceil(vista[1] / k);
      seVe.hidden = !(vista[1] > vista[0]) || vista[1] - vista[0] >= total;
      seVe.style.transform = 'translateX(' + (a / n * 100).toFixed(2) + '%) scaleX(' + ((b - a) / n).toFixed(4) + ')';
    }
    raiz.addEventListener('click', function (e) {
      // Con el cursor manda la línea señalada, aunque el clic caiga entre dos; con el teclado o el dedo, lo que se pulsó
      var m = (e.detail && lente.senalada()) || e.target.closest('.casa-linea'), caja = m ? m.parentNode : e.target.closest('.casa-pago');
      if (!caja || !op.alPulsar) return;
      if (!m) m = caja.firstChild;
      quitarGlobo(); op.alPulsar(grupoDe(caja.getAttribute('data-clave')).clave, Number(m.getAttribute('data-i')));
    });
    if (!op.uno) raiz.addEventListener('focusin', function (e) { var g = e.target.matches(':focus-visible') && grupoDe(e.target.getAttribute('data-clave')); if (g) decir(g.dice.replace(/, /g, '\n'), e.target.getBoundingClientRect(), 'abajo'); });
    if (!op.uno) raiz.addEventListener('focusout', quitarGlobo);
    var lente = lupa(raiz, { hasta: op.uno ? 20 : 14, marcas: function () { return lista(raiz.querySelectorAll('.casa-linea')); }, alSenalar: function (m, r) {
      var g = m && grupoDe(m.parentNode.getAttribute('data-clave'));
      if (g) decir(texto(g, Number(m.getAttribute('data-i'))), r, 'abajo', [raiz]); // cuelga de la orilla, debajo de su línea: arriba están el título y las líneas de junto
      if (op.alSenalar) op.alSenalar(g ? g.clave : null);
    }, alMover: seguir });
    // La figura que se queda como tira: cuánto mide, que puede ser más que su alto si el letrero lo pidió, y cuánto se encoge cada cosa. Así la tira es la misma a cualquier ancho
    function medir() {
      var c = figura.querySelector('.casa-cifra');
      figura.style.setProperty('--mide', figura.offsetHeight + 'px');
      figura.style.setProperty('--tira-lineas', Math.min(1, 44 / Math.max(1, raiz.offsetHeight)).toFixed(3));
      if (c) figura.style.setProperty('--tira-cifra', Math.min(1, 43 / Math.max(1, c.offsetHeight)).toFixed(3));
    }
    function acomodar() {
      if (!figura && (figura = raiz.closest('.casa-lineas--pegada'))) new ResizeObserver(medir).observe(figura);
      var nuevo = Math.max(1, Math.ceil(total * 2.4 / (raiz.clientWidth || 1e6)));
      if (nuevo !== k) { k = nuevo; pintar(); lente.olvidar(); }
      var paso = (raiz.clientWidth || 700) / Math.ceil(total / k);
      [raiz, barra].forEach(function (e) { e.setAttribute('data-paso', paso >= 9 ? 'ancho' : paso >= 4.2 ? 'medio' : 'fino'); });
      if (raiz.clientWidth) armar(op.armar, lista(raiz.querySelectorAll('.casa-linea')), { transform: 'scaleY(0)' });
    }
    acomodar();
    alCambiarDeAncho(raiz, acomodar);
    raiz.barra = barra;
    raiz.juntas = function () { return k; };
    // «tarda», en milisegundos: para que varias decisiones a la vez se vean pasar de izquierda a derecha
    raiz.decidir = function (clave, i, estado, tarda) { var g = grupoDe(clave), m = lineaDe(clave, i); g.renglones[i].estado = estado; m.style.setProperty('--tarda', (tarda || 0) + 'ms'); poner(m, g, i - i % k); if (aqui && aqui[1] === i && String(aqui[0]) === String(clave)) ponerAqui(); };
    raiz.marcar = function (clave, i) { aqui = i != null && i >= 0 ? [clave, i] : null; ponerAqui(); };
    raiz.ventana = function (desde, hasta) { vista = [desde, hasta]; ponerVista(); };
    raiz.resaltar = function (clave) { raiz.toggleAttribute('data-resalta', clave != null); lista(raiz.children).forEach(function (c) { c.toggleAttribute('data-si', c.getAttribute('data-clave') === String(clave)); }); };
    return raiz;
  }

  /* ---------- Dynamic: la frontera ----------
     Cada disco es un siniestro y su número son los días que lleva en su estatus. Los que tiene ERA se paran en la orilla, dentro del índigo; los que tiene alguien más cuelgan de ella.
     Junto a la orilla, los que llevan más días. El tamaño lo decide el volumen: el mayor con el que todos caben; si no cabe el número, queda el disco.
     En el teléfono, los de un área van en el renglón de su nombre, pegados a la cuenta, siempre que quepan: así se ve antes lo que toca hoy.
     lados: [{ cuantos, nombre, dice, alPulsar, areas: [{ clave, nombre, puntos: [{ clave, dias, largo, dice, estatus, tono }] }] }]; el primero es ERA
     op: { nombre, clave: [qué es el número, qué es el disco cuando son tantos que el número no cabe], alElegir(area), alAbrir(clave), armar }. Métodos: elegir(area), resaltar(estatus) */
  var DISCOS = [46, 42, 38, 34, 32, 30, 28, 26, 24, 20, 16, 13, 11, 9, 7];
  function frontera(lados, op) {
    var raiz = h('section', { class: 'casa-figura casa-frontera', 'aria-label': op.nombre }, lados.map(function (l, n) {
      return h('div', { class: 'casa-lado casa-lado--' + (n ? 'fuera' : 'dentro'), 'data-vacio': !l.cuantos }, h('div', { class: 'casa-lado-cifra' }, h('span', {}, l.nombre), cifra(numero.format(l.cuantos), { dice: l.dice, alPulsar: l.alPulsar })),
        h('div', { class: 'casa-areas' }, l.areas.map(function (a) {
          var discos = h('div', { class: 'casa-discos', role: 'group', 'aria-label': 'Siniestros en ' + a.nombre }, a.puntos.map(function (p) {
            return h('button', { type: 'button', class: 'casa-moneda' + (p.largo ? ' casa-moneda--largo' : ''), 'data-clave': p.clave, 'data-dias': p.dias, 'data-estatus-de': p.estatus, 'data-tono': p.tono, 'data-dice': p.dice, 'aria-label': p.dice.replace(/\n/g, ', ') }, h('span', {}, numero.format(p.dias)));
          }));
          conFlechas(discos, function () { return Number(discos.getAttribute('data-columnas') || 1) * (n ? 1 : -1); });
          return h('section', { class: 'casa-area', 'data-area': a.clave },
            h('button', { type: 'button', class: 'casa-area-nombre', 'aria-pressed': 'false', 'aria-label': a.nombre + ': ' + a.puntos.length + '. Ver la lista', onclick: function () { op.alElegir(a.clave); } }, h('span', {}, a.nombre), h('b', {}, numero.format(a.puntos.length))), discos);
        })));
    }));
    if (op.clave) raiz.lastChild.append(h('p', { class: 'casa-clave' }, h('span', { class: 'casa-con-dias' }, op.clave[0]), h('span', { class: 'casa-sin-dias' }, op.clave[1])));
    raiz.addEventListener('click', function (e) { var m = e.target.closest('.casa-moneda'); if (m) { quitarGlobo(); op.alAbrir(m.getAttribute('data-clave'), m); } });
    var zonas = lista(raiz.querySelectorAll('.casa-areas'));
    var lentes = zonas.map(function (z, n) { return lupa(z, { hasta: 48, fila: true, redonda: n ? 'abajo' : 'arriba', marcas: function () { return lista(z.querySelectorAll('.casa-moneda')); }, alSenalar: function (m, r) { if (m) decir(m.getAttribute('data-dice'), r, n ? 'abajo' : 'arriba', lista(raiz.querySelectorAll('.casa-discos,.casa-area-nombre,.casa-lado-cifra')), true); } }); });
    function acomodar() {
      raiz.removeAttribute('data-angosta'); raiz.style.removeProperty('--achica'); raiz.querySelectorAll('[data-junto]').forEach(function (a) { a.removeAttribute('data-junto'); });
      var numeros = lista(raiz.querySelectorAll('.casa-cifra')), largo = mayor(numeros, function (c) { return c.offsetWidth; }), columna = parseFloat(getComputedStyle(numeros[0].parentNode).maxWidth);
      if (largo > columna) raiz.style.setProperty('--achica', (Math.floor(columna / largo * 1000) / 1000).toFixed(3)); // los dos números, del mismo tamaño
      var nombres = zonas.map(function (z) { return lista(z.querySelectorAll('.casa-area-nombre')).map(function (b) { return b.offsetWidth; }); });
      var letreros = zonas.map(function (z) { return lista(z.querySelectorAll('.casa-area-nombre > span')).map(function (s) { return s.offsetWidth; }); }), cuenta = mayor(lista(raiz.querySelectorAll('.casa-area-nombre b')), function (b) { return b.offsetWidth; });
      var ancho = zonas[0].clientWidth, apiladas = getComputedStyle(zonas[0]).flexDirection === 'column', SEP = ancho < 760 ? 18 : 26;
      var alto = Math.max(116, mayor(lista(raiz.querySelectorAll('.casa-cifra')), function (c) { return c.offsetHeight; }) + 14), puesto = null; // las pilas llegan, con su nombre, a donde llega la cifra con el suyo
      DISCOS.some(function (p) {
        var g = p > 20 ? 4 : p > 12 ? 3 : 2, filas = Math.max(1, Math.floor((alto + g) / (p + g))), c = [];
        if (apiladas) {
          if (p > 16) return false;
          var caben = Math.floor((ancho + g) / (p + g)), junto = lados.map(function (l, n) { return l.areas.map(function (a, i) { return a.puntos.length > 0 && letreros[n][i] + 12 + a.puntos.length * (p + g) + 16 + cuenta <= ancho; }); });
          c = lados.map(function (l, n) { return l.areas.map(function (a, i) { return junto[n][i] ? a.puntos.length : caben; }); });
          if (p > 7 && mayor(lados, function (l) { return mayor(l.areas, function (a) { return Math.ceil(a.puntos.length / caben); }); }) * (p + g) > 72) return false;
          puesto = { p: p, g: g, c: c, junto: junto }; return true;
        }
        var bien = lados.every(function (l, n) {
          for (var r = 1; r <= filas; r++) {
            var cols = l.areas.map(function (a) { return Math.max(1, Math.ceil(a.puntos.length / r)); });
            if (suma(cols.map(function (x, i) { return Math.max(nombres[n][i], x * (p + g) - g); }), Number) + SEP * (cols.length - 1) <= ancho) { c[n] = cols; return true; }
          }
          return false;
        });
        if (!bien && p > 7) return false;
        puesto = { p: p, g: g, c: c, bien: bien }; return true;
      });
      // Si ni con el más chico caben, las áreas se reparten el ancho por igual, su nombre se parte y la figura crece hacia afuera de la orilla
      raiz.toggleAttribute('data-angosta', !apiladas && !puesto.bien);
      raiz.style.setProperty('--p', puesto.p + 'px'); raiz.style.setProperty('--g', puesto.g + 'px');
      raiz.toggleAttribute('data-sin-dias', puesto.p < 24);
      raiz.style.setProperty('--cuenta', cuenta + 'px');
      if (puesto.junto) zonas.forEach(function (z, n) { lista(z.children).forEach(function (a, i) { a.toggleAttribute('data-junto', puesto.junto[n][i]); }); });
      zonas.forEach(function (z, n) { lista(z.querySelectorAll('.casa-discos')).forEach(function (d, i) { var k = puesto.c[n] ? puesto.c[n][i] : 1; d.setAttribute('data-columnas', k); d.style.setProperty('--c', k); }); lentes[n].olvidar(); });
      armar(op.armar, lista(raiz.querySelectorAll('.casa-moneda')).sort(function (a, b) { return b.getAttribute('data-dias') - a.getAttribute('data-dias'); }), { transform: 'scale(.3)', opacity: 0 });
    }
    alCambiarDeAncho(raiz, acomodar);
    raiz.elegir = function (area) { raiz.querySelectorAll('.casa-area').forEach(function (s) { s.querySelector('.casa-area-nombre').setAttribute('aria-pressed', String(s.getAttribute('data-area') === area)); }); };
    raiz.resaltar = function (estatus) { raiz.toggleAttribute('data-resalta', !!estatus); raiz.querySelectorAll('.casa-moneda').forEach(function (m) { m.toggleAttribute('data-si', m.getAttribute('data-estatus-de') === estatus); }); };
    return raiz;
  }

  /* ---------- Dynamic: la vida de un siniestro ----------
     La orilla se dobla: sube mientras lo tuvo ERA y baja mientras lo tuvo alguien más; más largo, más días. El disco del final es el mismo que se pulsó en Inicio y está del lado de quien lo tiene.
     estancias: [{ dentro, nombre, dias, dice }], de la primera a la de hoy. op: { nombre, dentro: 'Días con ERA', fuera: 'Días fuera', armar }
     Método: cruzar(estancias, tambien): el disco pasa al otro lado frente a la persona; «tambien» cambia en ese mismo movimiento lo demás de la ficha. Devuelve una promesa */
  function estancias(datos, op) {
    var raiz = h('section', { class: 'casa-figura casa-historia', 'aria-label': op.nombre });
    var disco = null;
    function pintar() {
      // El lado en el que nunca ha estado se achica, como en la frontera
      var falta = [true, false].find(function (si) { return !datos.some(function (e) { return e.dentro === si; }); });
      if (falta == null) raiz.removeAttribute('data-vacio'); else raiz.setAttribute('data-vacio', falta ? 'dentro' : 'fuera');
      var hoy = datos[datos.length - 1], dias = function (si) { return numero.format(suma(datos.filter(function (e) { return e.dentro === si; }), function (e) { return e.dias; })); };
      disco = h('div', { class: 'casa-disco casa-disco--' + (hoy.dentro ? 'dentro' : 'fuera'), role: 'img', 'aria-label': hoy.dice.replace(/\n/g, ', ') }, cifra(numero.format(hoy.dias)), h('span', {}, hoy.dias === 1 ? 'día' : 'días'));
      raiz.replaceChildren(h('div', { class: 'casa-lado-cifra casa-historia-dentro' }, h('span', {}, op.dentro), cifra(dias(true))), h('div', { class: 'casa-lado-cifra casa-historia-fuera' }, h('span', {}, op.fuera), cifra(dias(false))),
        globo(h('ol', { class: 'casa-estancias' }, datos.map(function (e, i) {
          return h('li', { class: 'casa-estancia casa-estancia--' + (e.dentro ? 'dentro' : 'fuera'), 'data-globo': e.dice, 'data-lado': e.dentro ? null : 'abajo', vars: { '--dias': Math.max(1, e.dias) } }, h('span', {}, e.nombre), h('b', {}, i === datos.length - 1 ? '' : numero.format(e.dias)), i === datos.length - 1 ? h('span', { class: 'casa-oculto' }, e.dice.replace(/\n/g, ', ')) : null);
        })), '.casa-estancia > span:not(.casa-oculto),.casa-lado-cifra,.casa-disco'), disco);
      return disco;
    }
    pintar();
    // Un tramo más angosto que su nombre sólo lleva sus días, y uno todavía más angosto queda en pura marca: todo sale al señalarlo y está en la tabla
    function acomodar() { raiz.querySelectorAll('.casa-estancia').forEach(function (e) { e.removeAttribute('data-angosta'); e.toggleAttribute('data-angosta', e.firstChild.scrollWidth > e.firstChild.clientWidth); e.toggleAttribute('data-delgada', e.clientWidth < 26); }); }
    alCambiarDeAncho(raiz, function () { acomodar(); armar(op.armar, lista(raiz.querySelectorAll('.casa-estancia b')).concat(disco), { transform: 'scale(1,0)' }); });
    raiz.disco = function () { return disco; };
    raiz.cruzar = function (nuevas, tambien) {
      var hacer = function () { datos = nuevas; pintar(); acomodar(); if (tambien) tambien(); };
      quitarGlobo();
      return window.eraMovimiento ? window.eraMovimiento.compartido(disco, function () { return disco; }, hacer, 'casa-disco') : Promise.resolve(hacer());
    };
    return raiz;
  }

  /* ---------- Comercial: el año por delante ----------
     Cada plano es un contrato: lo grueso es lo que vale al año y lo largo, hasta cuándo dura. Los que vencen primero van arriba, así que la escalera enseña dónde se cae el año.
     Debajo del eje cuelga lo que puede entrar, desde el mes en que se espera cerrar. La raya naranja es la meta; sin meta, o en un formulario, no hay raya.
     Una sola escala arriba y abajo, porque se comparan: la decide lo que pida más lugar, y ninguna de las dos partes pasa de su alto, con cualquier dato.
     Con un filtro se mandan todos y lo que queda fuera lleva «apagado»: conserva su lugar y la escala, así que se ve qué parte es del total.
     Lo que cae antes o después de los doce meses tiene su propia columna, sólo si hay algo. Lo que no se puede dibujar se cuenta y se abre: lo dibujado y lo que falta suman el total.
     datos: { meses: [{ clave: '2026-12', nombre, largo, dice }], hoy, meta, textoMeta, contratos: [{ clave, nombre, valor, hasta, tarde, boceto, apagado, dice }], entradas: [{ clave, nombre, valor, desde, boceto, apagado, dice }],
              escala: cuánto vale el alto de arriba si con un filtro no se manda la meta, para que nada brinque,
              antes, despues: lo que dice el globo de esas dos columnas; el primer renglón es «Antes de diciembre de 2026» y «Después de noviembre de 2027», que es lo que sale si no vienen,
              faltan: { dice: 'Se dibujan 21 de 39 oportunidades', grupos: [{ clave: 'sin-monto', texto: '18 no tienen monto' }, { clave: 'sin-fecha', texto: '2, por 48, no tienen fecha' }] }, sin repetir ninguna,
              arriba: { nombre, texto, dice, alPulsar } o nulo si no hay nada; con «texto» vacío sólo sale lo que dice «nombre», sin número, abajo: { nombre, texto, dice, alPulsar, nota, de: { texto, dice, alPulsar } }, donde «de» es de cuántas sale y también se pulsa: «Puede entrar, de 65 oportunidades», clave: qué es lo grueso y qué es lo largo, aviso: lo que se dice en su lugar si no hay contratos; con uno que cuente no sale, aunque venga,
              etapas: [{ clave, nombre, piezas: [{ clave, lleno: 0 a 1, sin: le falta el monto, desde: cuándo se espera cerrar, apagado, dice }] }], en lugar de «entradas» cuando más de la mitad está en la primera etapa o no tiene monto }
     op: { nombre, alElegir(clave, pieza), alElegirEtapa(etapa), alAbrir(clave), armar }. alElegir recibe el mes, «antes», «despues» o el grupo que falta; sin él, los meses sólo se leen.
     Métodos: elegir(clave), elegirEtapa(etapa), actualizar(datos, clave de la pieza que se mueve) */
  function anio(datos, op) {
    var raiz = h('section', { class: 'casa-figura casa-anio' + (op.alElegir ? '' : ' casa-anio--fijo'), 'aria-label': op.nombre }), piezas = [], columnas = [], actual = null, ancla = 0, elegido = null, etapaElegida = null, medida = '', ancho = 0, laCifra = null, anchoCifra = 0, lugarBajo = [0, 0];
    var arriba = h('div', { class: 'casa-anio-arriba' }), eje = h('div', { class: 'casa-meses' }), abajo = h('div', { class: 'casa-anio-abajo' });
    raiz.append(eje, arriba, abajo);
    function columnaDe(f) { var k = f.slice(0, 7), m = datos.meses; return k < m[0].clave ? 'antes' : k > m[m.length - 1].clave ? 'despues' : k; }
    function columna(k) { return columnas.find(function (c) { return c.clave === k; }); }
    // En píxeles, el día dentro de su mes. Fuera de los doce no hay escala: lo que ya venció termina a media columna, y lo que sigue llega a la orilla o empieza en la suya
    function lugar(f) { var c = columna(columnaDe(f)), p = f.split('-').map(Number); return c.x0 + (c.x1 - c.x0) * p[2] / new Date(p[0], p[1], 0).getDate(); }
    function termina(f) { var k = columnaDe(f); return k === 'antes' ? columna(k).x1 / 2 : k === 'despues' ? ancho : lugar(f); }
    function empieza(f) { var k = columnaDe(f); return k === 'antes' ? columna(k).x1 * .3 : k === 'despues' ? columna(k).x0 + 10 : lugar(f); }
    function acomodarMeses() {
      var m = datos.meses, n = m.length, hay = {}, mide = function (t) { return t.length * 6.2 + 16; }, minuscula = function (t) { return t.charAt(0).toLowerCase() + t.slice(1); };
      datos.contratos.forEach(function (c) { hay[columnaDe(c.hasta)] = true; });
      (datos.etapas ? [].concat.apply([], datos.etapas.map(function (t) { return t.piezas; })) : datos.entradas).forEach(function (o) { if (o.desde) hay[columnaDe(o.desde)] = true; });
      var antes = 'Antes de ' + m[0].nombre, a = hay.antes ? mide(antes) : 0, d = hay.despues ? mide('Después') : 0;
      if (a && (ancho - a - d) / n < 76) { antes = 'Antes'; a = mide(antes); } // que los meses no se queden sin lugar
      var cada = (ancho - a - d) / n, salto = Math.max(1, Math.ceil(68 / cada)), x = 0;
      columnas = [].concat(a ? { clave: 'antes', nombre: antes, dice: datos.antes || 'Antes de ' + minuscula(m[0].largo), extremo: a, en: 'antes de ' + m[0].nombre } : [],
        m.map(function (o, i) { return { clave: o.clave, nombre: o.nombre, dice: o.dice, en: 'en ' + o.nombre, callado: i % salto > 0 }; }),
        d ? { clave: 'despues', nombre: 'Después', dice: datos.despues || 'Después de ' + minuscula(m[n - 1].largo), extremo: d, en: 'después de ' + m[n - 1].nombre } : []);
      columnas.forEach(function (c) { c.x0 = x; x += c.extremo || cada; c.x1 = x; });
    }
    // techo: lo que hay que dejar arriba de la meta para que quepa su letrero; sólo lo pide ella misma, cuando ya lo midió y no cupo
    function pintar(techo) {
      raiz.classList.toggle('casa-anio--sin-contratos', !datos.contratos.length);
      var valor = function (x) { return x.valor; }, H = arriba.clientHeight, W = raiz.clientWidth, asegurado = suma(datos.contratos, valor), entra = datos.etapas ? 0 : suma(datos.entradas, valor);
      if (!H || !W) return;
      ancho = W; quitarGlobo(); actual = null; piezas = [];
      raiz.classList.toggle('casa-anio--etapas', !!datos.etapas); // antes de medir
      acomodarMeses();
      var margen = parseFloat(getComputedStyle(raiz).getPropertyValue('--margen-px')), chico = getComputedStyle(abajo).display === 'flex', parte = function (x) { return (x / W * 100).toFixed(3) + '%'; };
      // Arriba manda la meta o lo asegurado; abajo, lo que puede entrar no pasa de su parte
      var tope = Math.max(datos.meta || 0, datos.escala || 0, asegurado * (datos.meta || datos.escala ? 1.08 : 1.3)), e = Math.min(tope ? H / tope : Infinity, entra ? H * (chico ? .38 : .5) / entra : Infinity); if (e === Infinity) e = 1;
      // Si lo asegurado deja menos de 64 píxeles debajo de la meta, la escala baja y su letrero va hasta arriba
      var sobre = !!datos.meta && (datos.meta - asegurado) * e < 64; if (sobre) e = Math.min(e, H / (Math.max(datos.meta, asegurado * 1.08) * 1.3), techo ? (H - techo) / Math.max(datos.meta, asegurado * 1.08) : Infinity);
      // La cifra se para en lo que sigue asegurado al final del año. Si eso no deja lugar para leerla, se baja la escala y la meta queda más abajo
      var A = datos.arriba || { nombre: '', texto: '' }, cifraArriba = cifra(A.texto, A), bloque = h('div', { class: 'casa-anio-cifra', hidden: !datos.arriba }, h('span', {}, A.nombre), cifraArriba); cifraArriba.hidden = !A.texto;
      arriba.replaceChildren(bloque);
      // Si no cabe con su letrero, se achica; nunca vuelve a crecer. Más angosta tiene menos contratos debajo, así que no va y viene entre dos tamaños
      // La coma de los miles baja más que los dígitos: sin su cola, 6,080 se lee 6.080. Con ella la cifra no se para: sube lo que mide la cola y 4 de aire
      var piso = 0, altoCifra = 0, libre = H * (chico ? .46 : .66), aire = bloque.firstChild.offsetHeight + 18, minimo = chico || H < 110 ? 28 : 44, coma = /,/.test(A.texto), cola = 0;
      var sobra = function () {
        raiz.style.setProperty('--cifra', Math.floor(libre) + 'px'); anchoCifra = A.texto ? cifraArriba.offsetWidth : bloque.offsetWidth; altoCifra = cifraArriba.offsetHeight;
        piso = e * suma(datos.contratos.filter(function (c) { return termina(c.hasta) > W - margen - anchoCifra - 16; }), valor); cola = coma ? altoCifra * .21 + 4 : 0;
        return H - piso - cola - aire - altoCifra;
      };
      laCifra = cifraArriba;
      if (datos.arriba) for (var vuelta = 0, s = sobra(); vuelta < 5 && s < -1; vuelta++, s = sobra()) {
        if (altoCifra + s < minimo && piso) e *= entre((H - cola - aire - minimo) / piso, .2, 1); // ni así: baja la escala
        libre *= Math.max(minimo, altoCifra + s) / altoCifra;
      }
      piso += cola; bloque.style.bottom = piso.toFixed(1) + 'px';
      var y = 0, letreros = [];
      datos.contratos.slice().sort(function (a, b) { return a.hasta > b.hasta ? -1 : a.hasta < b.hasta ? 1 : 0; }).forEach(function (c) {
        var t = c.boceto ? Math.max(10, c.valor * e) : c.valor * e, alto = Math.max(c.tarde ? 3 : 1.5, t - (t >= 4 ? 1.5 : .5)), x = Math.max((c.tarde ? .012 : .004) * W, termina(c.hasta)), losa = h('i', { class: 'casa-losa' + (c.boceto ? ' casa-losa--boceto' : c.tarde ? ' casa-losa--tarde' : '') + (c.apagado ? ' casa-apagada' : ''), 'data-clave': c.clave });
        losa.style.width = parte(x); losa.style.height = alto.toFixed(1) + 'px'; losa.style.bottom = y.toFixed(1) + 'px';
        arriba.append(losa);
        piezas.push({ d: c, nodo: losa, arriba: true, x0: 0, x1: x, y0: H - y - alto, y1: H - y, mes: columnaDe(c.hasta) });
        // Junto a un plano delgado el nombre sube un poco: si no, el de abajo parecería subrayarlo
        if (t >= 13 && !c.apagado) letreros.push({ c: c, x: x, y: y + Math.max(5, (alto - 18) / 2), centro: y + (alto - 18) / 2, alto: alto });
        y += Math.max(t, c.tarde ? 3.5 : 0);
      });
      // El nombre va donde termina el plano. Si ahí no cabe, dentro; si tampoco, sale al señalarlo
      var alturaMeta = Math.min(H - 3, (datos.meta || 0) * e), ocupado = [{ x0: W - margen - bloque.offsetWidth - 24, x1: W, y0: piso, y1: H }];
      if (datos.meta) ocupado.push({ x0: 0, x1: W, y0: alturaMeta - 2, y1: alturaMeta + 5 });
      letreros.sort(function (a, b) { return b.c.valor - a.c.valor; }).forEach(function (l) {
        var s = h('span', { class: 'casa-losa-nombre' }, h('b', {}, l.c.nombre), numero.format(l.c.valor));
        arriba.append(s);
        var w = s.offsetWidth, r = { x0: l.x + 10, x1: l.x + 10 + w, y0: l.y, y1: l.y + 18 }, choca = function (o) { return r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0; };
        if (r.x1 > W - 8 || ocupado.some(choca)) {
          if (l.alto < 16 || l.x < w + 24) { s.remove(); return; }
          r.x1 = l.x - 10; r.x0 = r.x1 - w; l.y = l.centro; s.classList.add('casa-losa-nombre--dentro');
        }
        s.style.left = r.x0.toFixed(1) + 'px'; s.style.bottom = l.y.toFixed(1) + 'px'; ocupado.push(r);
      });
      // Qué es lo grueso y qué es lo largo, dicho una vez. En el teléfono, y cuando arriba no hay lugar, va abajo, donde sí cabe
      var clave = datos.contratos.length && datos.clave ? h('p', { class: 'casa-clave' }, datos.clave) : null, aviso = datos.aviso && datos.contratos.every(function (c) { return c.apagado; }) ? h('p', { class: 'casa-clave casa-anio-aviso' }, datos.aviso) : null, metaAbajo = datos.meta && chico && sobre && !aviso ? h('p', { class: 'casa-clave' }, datos.textoMeta) : null;
      var claveArriba = !!clave && !chico && !datos.meta && !aviso;
      if (claveArriba) { // en una ventana angosta se parte en dos y se encimaría con los contratos: entonces también va abajo
        arriba.append(clave);
        var hasta = clave.offsetTop + clave.offsetHeight + 4, fin = margen + clave.offsetWidth + 8;
        if (piezas.some(function (p) { return p.y0 < hasta && p.x1 > margen; }) || ocupado.some(function (o) { return H - o.y1 < hasta && o.x0 < fin && o.x1 > margen; })) { clave.remove(); claveArriba = false; }
      }
      if (aviso) arriba.append(aviso);
      if (datos.meta) {
        var raya = h('div', { class: 'casa-anio-meta' + (sobre ? ' casa-anio-meta--sobre' : '') }, aviso || metaAbajo ? null : h('span', {}, datos.textoMeta, chico || sobre ? null : clave));
        raya.style.bottom = alturaMeta.toFixed(1) + 'px';
        raya.style.setProperty('--sube', Math.round(H - alturaMeta) + 'px');
        raya.style.setProperty('--libre', Math.round(W - bloque.offsetWidth - margen * 3) + 'px');
        if (alturaMeta < piso + bloque.offsetHeight + 8) raya.style.right = (bloque.offsetWidth + margen + 16) + 'px';
        arriba.append(raya);
        // En un teléfono angosto el letrero se parte en muchos renglones: si se encima con los contratos, va abajo
        var dicho = raya.firstChild;
        if (chico && dicho && piezas.some(function (p) { return p.y0 < raya.offsetTop + dicho.offsetTop + dicho.offsetHeight + 4 && p.x1 > margen; })) { dicho.remove(); metaAbajo = h('p', { class: 'casa-clave' }, datos.textoMeta); }
        var letrero = sobre && raya.firstChild ? raya.firstChild.offsetHeight + 16 : 0; if (letrero > Math.max(techo || 0, H - alturaMeta)) return pintar(letrero);
      }
      // Abajo, la misma escala. Lo que mide menos de tres píxeles se junta por mes
      var chicas = {}, z = 0, lista2 = [], bajoEje = H + eje.offsetHeight;
      (datos.etapas ? [] : datos.entradas).slice().sort(function (a, b) { return a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0; }).forEach(function (o) {
        var m = columnaDe(o.desde);
        if (o.boceto || o.valor * e >= 3) { lista2.push({ d: o, valor: o.valor, mes: m }); return; }
        var g = m + (o.apagado ? ' apagadas' : '');
        if (!chicas[g]) lista2.push(chicas[g] = { d: o, valor: 0, mes: m, varias: [] });
        chicas[g].valor += o.valor; chicas[g].varias.push(o);
      });
      abajo.replaceChildren();
      lista2.forEach(function (o) {
        var t = o.valor * e, alto = o.d.boceto ? Math.max(7, t) : Math.max(1.5, t - (t >= 4 ? 1.5 : .5)), x = Math.min(.985 * W, empieza(o.d.desde)), varias = o.varias && o.varias.length > 1;
        var pieza = h('i', { class: 'casa-pieza' + (o.d.boceto ? ' casa-pieza--boceto' : '') + (o.d.apagado ? ' casa-apagada' : ''), 'data-clave': varias ? null : o.d.clave }, !varias && t >= 15.5 && W - x > 150 && !o.d.boceto && !o.d.apagado ? h('span', {}, o.d.nombre) : null);
        pieza.style.left = parte(x); pieza.style.top = z.toFixed(1) + 'px'; pieza.style.height = alto.toFixed(1) + 'px';
        abajo.append(pieza);
        piezas.push({ d: varias ? { clave: null, apagado: o.d.apagado, dice: numero.format(o.varias.length) + ' oportunidades chicas\nPueden entrar ' + numero.format(o.valor) + ' ' + columna(o.mes).en } : o.d, nodo: pieza, x0: x, x1: W, y0: bajoEje + z, y1: bajoEje + z + alto, mes: o.mes });
        z += o.d.boceto ? alto + 1.5 : t;
      });
      // Lo que no se puede dibujar no desaparece: cuántas son, por qué, y al pulsar salen
      var F = datos.faltan && datos.faltan.grupos.length ? datos.faltan : null, falta = F ? h(datos.etapas ? 'span' : 'p', { class: 'casa-falta' }, datos.etapas ? null : F.dice + '. ', F.grupos.map(function (g, i) {
        return [datos.etapas || !i ? null : i === F.grupos.length - 1 ? ' y ' : ', ', datos.etapas && g.clave === 'sin-monto' ? h('i', { class: 'casa-cuadro-muestra' }) : null, h('button', { type: 'button', class: 'casa-num', 'data-clave': g.clave }, g.texto)];
      }), datos.etapas ? null : '.') : null;
      var bajo = datos.abajo ? h('div', { class: 'casa-anio-cifra casa-anio-cifra--abajo' }, datos.abajo.texto ? cifra(datos.abajo.texto, datos.abajo) : null, h('span', {}, datos.abajo.nombre, datos.abajo.de ? [', de ', h('button', { type: 'button', class: 'casa-num', 'aria-label': datos.abajo.de.dice, onclick: datos.abajo.de.alPulsar }, datos.abajo.de.texto)] : null, datos.abajo.nota ? h('small', {}, datos.abajo.nota) : null, datos.etapas ? falta : null)) : null, pie = datos.etapas ? null : falta;
      if (bajo) abajo.append(bajo);
      if (pie) abajo.append(pie);
      if (metaAbajo) abajo.append(metaAbajo);
      var alPie = clave && !chico && !aviso && (datos.meta ? sobre : !claveArriba) ? clave : null; if (alPie) abajo.append(alPie);
      if (clave && chico) abajo[datos.etapas ? 'prepend' : 'append'](clave); // habla de los contratos: con etapas va pegada a ellos
      if (datos.etapas) z = pintarEtapas(bajo, W - margen * 2, chico);
      // La cifra de abajo cuelga de lo que empieza antes que ella: nunca se le encima una pieza
      if (bajo && !chico && !datos.etapas) bajo.style.top = Math.max(15, mayor(piezas.filter(function (p) { return !p.arriba && p.x0 < margen + bajo.offsetWidth + 4; }), function (p) { return p.y1 - bajoEje; }) + 10).toFixed(1) + 'px';
      [pie, alPie].forEach(function (n) { if (n && bajo) n.style.setProperty('--libre', Math.round(W - margen * 2 - bajo.offsetWidth - 28) + 'px'); });
      var fondo = function (n, aire) { return n ? n.offsetTop + n.offsetHeight + aire : 0; }, junto = function (n, aire) { return n ? n.offsetHeight + aire : 0; };
      if (pie && alPie) pie.style.bottom = 3 + junto(alPie, 2) + 'px';
      raiz.style.setProperty('--abajo', Math.ceil(datos.etapas ? Math.max(z + 12, chico ? 0 : fondo(bajo, 12)) + junto(alPie, 6) : chico ? z + (bajo ? junto(bajo, 20) : 8) + junto(pie, 8) + junto(metaAbajo, 8) + junto(clave, 8) : Math.max(z + 6 + junto(pie, 3) + junto(alPie, 2), fondo(bajo, 1), z ? 92 : 0)) + 'px');
      eje.replaceChildren.apply(eje, columnas.map(function (c) {
        return h(op.alElegir ? 'button' : 'span', { type: op.alElegir ? 'button' : null, class: 'casa-mes' + (c.extremo ? ' casa-mes--extremo' : ''), 'data-clave': c.clave, 'aria-label': op.alElegir ? c.dice.replace(/\n/g, '. ') : null, vars: c.extremo ? { '--ancho': parte(c.extremo) } : null }, h('span', {}, c.nombre));
      }));
      if (op.alElegir) conFlechas(eje);
      var hoy = h('i', { class: 'casa-hoy' }); hoy.style.left = parte(lugar(datos.hoy)); arriba.append(hoy);
      marcar();
    }
    // Lo elegido se ve en el eje, en lo que falta y en los cuadros. Se escriben los meses que caben; el elegido, siempre, y entonces calla el que quedaría encima
    function marcar() {
      var e = columna(elegido);
      lista(eje.children).forEach(function (b, i) {
        var c = columnas[i];
        if (op.alElegir) b.setAttribute('aria-pressed', String(c === e));
        b.firstChild.hidden = c !== e && !!(c.callado || (e && !c.extremo && Math.abs(c.x0 - e.x0) < 68 && c.x1 - c.x0 < 68));
      });
      raiz.querySelectorAll('.casa-falta .casa-num').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-clave') === elegido)); });
      alumbrar(elegido);
    }
    // Un cuadro no tiene fecha en el dibujo: al señalar o elegir un mes, o lo que falta, se prenden los suyos
    function alumbrar(k) {
      var todos = lista(zonaEtapas.querySelectorAll('.casa-cuadro')), si = k ? todos.filter(function (c) { return c.getAttribute('data-de').split(' ').indexOf(k) >= 0; }) : [];
      zonaEtapas.toggleAttribute('data-resalta', si.length > 0);
      todos.forEach(function (c) { c.toggleAttribute('data-si', si.indexOf(c) >= 0); });
    }
    /* Las oportunidades contadas por etapa: una por cuadro, llena hasta la probabilidad de su etapa; punteada, si le falta el monto.
       Es para cuando casi todo va empezando: en dinero no se verían. No tocan el eje, porque su lugar no es una fecha */
    var zonaEtapas = h('div', { class: 'casa-etapas' });
    var lenteEtapas = lupa(zonaEtapas, { hasta: 30, fila: true, redonda: 'abajo', marcas: function () { return lista(zonaEtapas.querySelectorAll('.casa-cuadro:not(.casa-apagada)')); }, alSenalar: function (m, r) { if (m) decir(m.getAttribute('data-dice'), r, 'abajo', aLaVista().concat(lista(zonaEtapas.querySelectorAll('.casa-cuadros')))); } });
    zonaEtapas.addEventListener('click', function (e) {
      var c = e.target.closest('.casa-cuadro'), n = e.target.closest('.casa-area-nombre'); e.stopPropagation(); quitarGlobo();
      if (c && op.alAbrir) op.alAbrir(c.getAttribute('data-clave')); else if (n && op.alElegirEtapa) op.alElegirEtapa(n.parentNode.getAttribute('data-clave'));
    });
    function pintarEtapas(bajo, cabe, chico) {
      zonaEtapas.replaceChildren.apply(zonaEtapas, datos.etapas.map(function (t) {
        var cuadros = h('div', { class: 'casa-cuadros', role: 'group', 'aria-label': 'Oportunidades en ' + t.nombre }, t.piezas.map(function (q) {
          return h('button', { type: 'button', class: 'casa-cuadro' + (q.sin ? ' casa-cuadro--sin' : '') + (q.apagado ? ' casa-apagada' : ''), disabled: q.apagado, 'data-clave': q.clave, 'data-de': q.apagado ? '' : (q.desde ? columnaDe(q.desde) : q.sin ? '' : 'sin-fecha') + (q.sin ? ' sin-monto' : ''), 'data-dice': q.dice, 'aria-label': q.dice.replace(/\n/g, ', '), vars: { '--lleno': q.sin ? 0 : q.lleno } });
        }));
        conFlechas(cuadros, function () { return Number(cuadros.getAttribute('data-columnas') || 1); });
        var n = t.piezas.filter(function (q) { return !q.apagado; }).length;
        return h('section', { class: 'casa-etapa', 'data-clave': t.clave }, h('button', { type: 'button', class: 'casa-area-nombre', 'aria-pressed': String(t.clave === etapaElegida), 'aria-label': t.nombre + ': ' + n + '. Ver la lista' }, h('span', {}, t.nombre), h('b', {}, numero.format(n))), cuadros);
      }));
      abajo.append(zonaEtapas);
      zonaEtapas.removeAttribute('data-filas');
      // Lo escrito a la izquierda conserva su lugar aunque con un filtro diga algo más corto: así los cuadros no brincan
      if (lugarBajo[0] !== ancho) lugarBajo = [ancho, 0];
      if (bajo) lugarBajo[1] = Math.max(lugarBajo[1], bajo.offsetWidth);
      var izq = chico || !lugarBajo[1] ? 0 : lugarBajo[1] + 40, nombres = lista(zonaEtapas.querySelectorAll('.casa-area-nombre')).map(function (b) { return b.offsetWidth - 6; }), puesto = null;
      cabe -= izq; zonaEtapas.style.marginLeft = izq + 'px';
      var columnasEn = function (r) { return datos.etapas.map(function (t) { return Math.max(1, Math.ceil(t.piezas.length / r)); }); };
      // El cuadro más grande que no baje la lista de hoy: 66 de alto ya los ocupa la cifra de al lado, y por un cuadro de 16 se ceden diez más. Más chico cuesta que se vean; más alto, que se vea el trabajo
      if (!chico) [18, 16, 14, 12].forEach(function (q) {
        for (var r = 1; r <= 7 && r * (q + 3) <= 96; r++) {
          var c = columnasEn(r), alto = Math.max(66, r * (q + 3)), costo = alto + (18 - q) * 6 + (alto > 78 ? 20 : 0);
          if (suma(c.map(function (x, i) { return Math.max(nombres[i], x * (q + 3) - 3); }), Number) + 18 * (c.length - 1) > cabe) continue;
          if (!puesto || costo < puesto.costo) puesto = { q: q, c: c, costo: costo };
          break;
        }
      });
      // Si los nombres no caben uno junto a otro, y siempre en el teléfono, cada etapa va en su renglón con sus cuadros al lado
      if (!puesto) {
        zonaEtapas.setAttribute('data-filas', '');
        var muchas = mayor(datos.etapas, function (t) { return t.piezas.length; }), k = function (q) { return Math.max(1, Math.floor((cabe - 140 + 3) / (q + 3))); }, q = [12, 11, 10].find(function (x) { return Math.ceil(muchas / k(x)) <= 4; }) || 10;
        puesto = { q: q, c: datos.etapas.map(function () { return k(q); }) };
      }
      zonaEtapas.style.setProperty('--q', puesto.q + 'px');
      lista(zonaEtapas.querySelectorAll('.casa-cuadros')).forEach(function (d, i) { d.setAttribute('data-columnas', puesto.c[i]); d.style.setProperty('--c', puesto.c[i]); });
      lenteEtapas.olvidar();
      return zonaEtapas.offsetTop + zonaEtapas.offsetHeight;
    }
    function piezaEn(x, y) { // cada una responde en siete píxeles o más; gana la que tiene el centro más cerca
      var mejor = null, menor = 1;
      piezas.forEach(function (p) {
        if (p.d.apagado) return;
        var m = Math.max(7, p.y1 - p.y0) / 2, d = Math.abs(y - (p.y0 + p.y1) / 2) / m;
        if (d <= menor && (p.arriba ? x <= p.x1 + 230 && x < ancho - 200 : x >= p.x0 - 6)) { menor = d; mejor = p; }
      });
      return mejor;
    }
    // Lo que un globo no tapa: los nombres de los contratos y de las piezas, las cifras, la meta y los meses
    function aLaVista() { return lista(raiz.querySelectorAll('.casa-losa-nombre,.casa-pieza > span,.casa-anio-cifra,.casa-anio-meta > span,.casa-clave,.casa-falta,.casa-meses,.casa-etapa .casa-area-nombre')); }
    function senalar(p, mes, x) {
      var que = p || mes;
      if (que === actual && !(p && Math.abs(x - ancla) > 90)) return; // sobre el mismo plano, el globo sólo se mueve si el cursor ya se alejó
      if (actual) raiz.querySelectorAll('.casa-senalada').forEach(function (n) { n.classList.remove('casa-senalada'); n.style.transform = ''; });
      actual = que; ancla = x; raiz.classList.toggle('casa-con-lupa', !!p);
      alumbrar(mes ? mes.getAttribute('data-clave') : elegido);
      var z = raiz.getBoundingClientRect();
      if (p) {
        var grueso = p.y1 - p.y0; p.nodo.classList.add('casa-senalada');
        if (grueso < 12 && !quieto()) p.nodo.style.transform = 'scaleY(' + (12 / grueso).toFixed(2) + ')';
        decir(p.d.dice, { left: z.left + x - 6, right: z.left + x + 6, top: z.top + p.y0, bottom: z.top + p.y1 }, 'derecha', aLaVista());
      } else if (mes) { // el del mes, encima de lo que ese mes sigue asegurado
        mes.classList.add('casa-senalada');
        var m = mes.getBoundingClientRect(), cima = piezas.reduce(function (y, q) { return q.arriba && q.x1 > m.left - z.left ? Math.min(y, q.y0) : y; }, arriba.clientHeight);
        decir(columna(mes.getAttribute('data-clave')).dice, { left: m.left, right: m.right, top: z.top + cima, bottom: m.bottom }, 'arriba', aLaVista());
      }
      else quitarGlobo();
    }
    function alPuntero(e) {
      var en = function (s) { return e.target.closest && e.target.closest(s); };
      if (en('.casa-etapas,.casa-falta')) return { p: null, mes: null };
      var z = raiz.getBoundingClientRect(), x = e.clientX - z.left, y = e.clientY - z.top, enEje = en('.casa-mes'), enCifra = en('.casa-cifra,.casa-num'), p = enEje || enCifra ? null : piezaEn(x, y);
      return { p: p, mes: p || enCifra ? null : enEje || eje.children[columnas.findIndex(function (c) { return x < c.x1; })] || eje.lastChild };
    }
    raiz.addEventListener('pointermove', function (e) { if (e.pointerType !== 'touch') { var q = alPuntero(e); senalar(q.p, op.alElegir ? q.mes : null, e.clientX - raiz.getBoundingClientRect().left); } });
    raiz.addEventListener('pointerleave', function () { senalar(null, null); });
    raiz.addEventListener('focusin', function (e) { if (e.target.matches('.casa-mes:focus-visible')) senalar(null, e.target); });
    raiz.addEventListener('focusout', function () { senalar(null, null); });
    raiz.addEventListener('click', function (e) {
      if (!op.alElegir || e.target.closest('.casa-cifra,.casa-anio-cifra > span > .casa-num')) return;
      var falta = e.target.closest('.casa-falta .casa-num'), q = alPuntero(e); quitarGlobo();
      if (falta) op.alElegir(falta.getAttribute('data-clave'), null); else if (q.p || q.mes) op.alElegir(q.p ? q.p.mes : q.mes.getAttribute('data-clave'), q.p ? q.p.d.clave : null);
    });
    alCambiarDeAncho(raiz, function (letra) {
      var m = raiz.clientWidth + '/' + arriba.clientHeight;
      if (m === medida && !(letra && laCifra && Math.abs(laCifra.offsetWidth - anchoCifra) >= 1)) return; // cambió el tamaño, o llegó la letra y la cifra ya no mide lo mismo
      medida = m; pintar();
      var orden = piezas.filter(function (p) { return p.arriba; }).reverse().concat(piezas.filter(function (p) { return !p.arriba; }));
      armar(op.armar, orden.map(function (p) { return p.nodo; }).concat(lista(raiz.querySelectorAll('.casa-cuadro'))), { transform: 'scaleX(0)' });
    });
    raiz.elegir = function (clave) { elegido = clave; if (columnas.length) marcar(); };
    raiz.elegirEtapa = function (etapa) { etapaElegida = etapa; raiz.querySelectorAll('.casa-etapa').forEach(function (s) { s.firstChild.setAttribute('aria-pressed', String(s.getAttribute('data-clave') === etapa)); }); };
    raiz.actualizar = function (nuevos, mueve) {
      var antes = mueve && piezas.find(function (p) { return p.d.clave === mueve; });
      datos = nuevos; pintar();
      var p = mueve && piezas.find(function (x) { return x.d.clave === mueve; });
      if (!p || quieto() || !p.nodo.animate) return;
      // Un contrato se estira hasta su fecha nueva; una oportunidad cambia de mes, o cae en el suyo si acaba de llegar
      var de = p.arriba ? { transform: 'scaleX(' + (antes ? (antes.x1 / p.x1).toFixed(4) : 0) + ')' } : antes ? { transform: 'translate(' + (antes.x0 - p.x0).toFixed(1) + 'px,' + (antes.y0 - p.y0).toFixed(1) + 'px)' } : { transform: 'translateY(-' + (p.y1 - H0() + 8).toFixed(1) + 'px)' };
      p.nodo.animate([de, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.8,0,.2,1)' });
    };
    function H0() { return arriba.clientHeight + eje.offsetHeight; }
    return raiz;
  }

  /* ---------- Mesa: los pasos de un folio ----------
     pasos: [{ nombre, quien, cuando }]; van: cuántos ya se dieron. El siguiente es donde está */
  function turno(pasos, van) {
    var aqui = pasos[van];
    return globo(h('ol', { class: 'casa-turno', 'aria-label': 'Paso ' + (van + 1) + ' de ' + pasos.length + ': ' + aqui.nombre + ', ' + aqui.quien }, pasos.map(function (p, i) {
      return h('li', { class: i < van ? 'casa-hecho' : i === van ? 'casa-aqui' : null, 'data-globo': p.nombre + '\n' + p.quien + (p.cuando ? '\n' + p.cuando : ''), 'aria-hidden': 'true' });
    })));
  }

  /* ---------- Barras ---------- */
  function barras(datos, formato, alElegir) {
    var tope = mayor(datos, function (x) { return x.valor; }) || 1;
    return h('ul', { class: 'casa-barras' }, datos.map(function (x) {
      return h('li', {}, h('button', { type: 'button', class: 'casa-barra' + (x.cerrada ? ' casa-barra--cerrada' : ''), onclick: function () { if (alElegir) alElegir(x); } },
        h('span', {}, x.nombre), h('span', { class: 'casa-barra-linea' }, h('i', { vars: { '--parte': (x.valor / tope).toFixed(4) } }), h('span', {}, formato(x.valor), x.nota ? h('small', {}, ' ' + x.nota) : null))));
    }));
  }

  window.casaFiguras = Object.freeze({ version: '2.1.4', h: h, cifra: cifra, globo: globo, decir: decir, quitarGlobo: quitarGlobo, conFlechas: conFlechas, lupa: lupa, armar: armar, menu: menu, renglones: renglones, frontera: frontera, estancias: estancias, anio: anio, turno: turno, barras: barras });
})();
