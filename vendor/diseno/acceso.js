/* La entrada de los sistemas. Versión 3.0.1. Es un lugar vivo:
   1. El rayo de ERA, entero y con la forma exacta de su logotipo. Sus dos piezas llegan por su filo y se tocan en el punto; adentro lleva luz.
   2. El campo de cada sistema, en trazo continuo: en Vida, una cinta de líneas por la que corre un latido; en Dynamic, un mar de puntos que llega a la orilla;
      en Comercial, planos de luz que se cruzan con la inclinación del rayo.
   3. Cada pocos segundos una luz baja por el rayo, que se levanta entero y vuelve a su lugar, y la orilla ondea. La primera vez, además, corre hasta el botón y dibuja su
      contorno: es lo que toca hacer.
   4. El cursor, sin pulsar: la luz del rayo lo sigue, el campo se abre a su paso, las letras se estiran y la orilla responde como una cuerda.
   5. Al entrar, el nombre viaja a su lugar en el menú y el índigo se recoge hasta el encabezado: es la misma casa, ya abierta.
   Se usa con <div class="casa-acceso" data-figura="plano|punto|linea">; si está a la vista, empieza sola. Se puede detener; se duerme al minuto de que nadie la usa y
   si la página no está a la vista. Con «reducir movimiento» todo está en su lugar y no se mueve.
   Es un adorno y nunca estorba: si le falta su hoja o el lienzo, no dibuja nada, y el nombre y el botón siguen en su lugar.
   casaAcceso.estado(nombre): cargando, entrar (hay un botón de Microsoft), abriendo (ya se pulsó) o quieto (un aviso: se calma y no cae corriente).
   casaAcceso.abrir(cambio, {nombre, logo, marco}): cambio enseña el sistema; los otros dicen dónde quedaron su nombre y su logotipo, y hasta dónde llega su índigo. */
(function () {
  'use strict';
  // El rayo del logotipo, trazado del original, en su cuadro de 350 por 467: dos piezas que se tocan en (146.5, 234.7)
  var ALTA = 'M173.2 1.6L7 225.5C-1.5 236.9 -.8 259 8 271.5C17.5 284.9 38.6 290.1 50.5 283.9L146.5 234.7Z', BAJA_ = 'M120 466.1L344.5 194.4C351.2 186.2 350.6 169 343 159.5C335.1 149.5 317.9 146.2 308.5 151.1L146.5 234.7Z';
  var CUADRO = 467, LLEGA = 820, BAJA = 520, CORRE = 460, RODEA = 420, PASA = 1250, DESCANSA = 2300, DUERME = 60000, PASO = 10, TAU = 6.2832;
  var ATIENDE = ['pointerover', 'pointerout', 'focusin', 'focusout'];
  function sale(x) { return 1 - Math.pow(1 - x, 4); }
  function topa(x, a, b) { return x < a ? a : x > b ? b : x; }
  function azar(i) { var x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); }  // siempre el mismo dibujo

  var montado = null, atendida = null, ABRE = 'Abriendo la página de Microsoft…';
  /* Con esto se puede dibujar. Sin su hoja, el lienzo mediría lo que la página y la haría crecer sin fin */
  function puede(raiz) { var l = raiz.querySelector('.casa-acceso-lienzo'); return !!l && typeof Path2D === 'function' && !!l.getContext && !!l.getContext('2d') && getComputedStyle(l).position === 'absolute'; }
  function frena(ev) { if (ev.target.closest('.casa-acceso-ms[aria-busy="true"]')) ev.stopImmediatePropagation(); }  // ya se pidió: otra pulsación no hace nada
  /* Lo que oye y ve quien usa la entrada, se dibuje o no: que ya se está abriendo la página de Microsoft y, si nadie tenía el foco, que toca iniciar sesión */
  function avisar(raiz, e) {
    var b = raiz.querySelector('.casa-acceso-ms'), caja = b && b.closest('.casa-acceso-caja'), dice = caja && caja.querySelector('.casa-acceso-espera');
    if (!caja) return;
    if (!dice) { dice = document.createElement('p'); dice.className = 'casa-acceso-espera'; dice.setAttribute('role', 'status'); caja.append(dice); }
    if (atendida !== raiz) {
      atendida = raiz; raiz.addEventListener('click', frena, true);
      window.addEventListener('pageshow', function (ev) { if (ev.persisted && raiz.querySelector('.casa-acceso-ms[aria-busy]')) avisar(raiz, 'entrar'); });  // se regresó sin entrar
    }
    if (e === 'abriendo') { b.setAttribute('aria-busy', 'true'); if (caja.textContent.indexOf(ABRE) < 0) dice.textContent = ABRE; } else { b.removeAttribute('aria-busy'); dice.textContent = ''; }
    var h = caja.querySelector('h1'); if (e === 'entrar' && h && h.getClientRects().length && document.activeElement === document.body) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  function montar(raiz) {
    var lienzo = raiz.querySelector('.casa-acceso-lienzo'), arriba = raiz.querySelector('.casa-acceso-arriba'), nombre = raiz.querySelector('.casa-acceso-nombre'), marca = raiz.querySelector('.casa-acceso-logo'), pausa = raiz.querySelector('.casa-acceso-pausa');
    var c = lienzo.getContext('2d'), figura = raiz.getAttribute('data-figura'), quieto = matchMedia('(prefers-reduced-motion:reduce)'), fuerte = matchMedia('(forced-colors:active)'), escala = null, razon = 0;
    var alta = new Path2D(ALTA), baja = new Path2D(BAJA_), ancho, alto, orilla, caja, limpia, boton, color, estado = 'cargando', antes = 'entrar', nacio = null, chispa = null, detenido = false, cuadro = 0, vivo = true;
    var raton = { x: 0, y: 0, hay: false, fuerza: 0 }, carga = 0, previo = 0, pulso = null, espera = 0, atento = false, primera = true;
    var T = 0, vida = 1, usada = 0, golpes = [], rastro = [], late = -1e6, lado = 0, letras = [], agua = null, sube = null, resto = 0, inquieta = false, planos = [], salto = 0, brinca = 0, luzX = 0, luzY = 0;

    function fijo() { return quieto.matches || fuerte.matches; }  // con contraste alto el lienzo no se ve: tampoco se mueve nada

    /* Cada letra por separado, para que se estire desde la orilla. Se quedan donde estaban: al partir la palabra se perdería el ajuste entre letras */
    function partir() {
      var texto = nombre.getAttribute('data-nombre'), nodo = nombre.firstChild, em = parseFloat(getComputedStyle(nombre).fontSize), sitio = [], r = document.createRange(), i;
      if (!nodo || nodo.nodeType !== 3 || nodo.data.trim() !== texto) return;
      nodo.data = texto;
      for (i = 0; i < texto.length; i++) { r.setStart(nodo, i); r.setEnd(nodo, i + 1); sitio.push(r.getBoundingClientRect().left); }
      var oculto = document.createElement('span'), grupo = document.createElement('span'); oculto.className = 'casa-oculto'; oculto.textContent = texto; grupo.setAttribute('aria-hidden', 'true');
      for (i = 0; i < texto.length; i++) { var e = document.createElement('span'); e.className = 'casa-acceso-letra'; e.textContent = texto[i]; e.setAttribute('data-l', texto[i]); grupo.append(e); letras.push({ e: e, s: 0, v: 0, puesta: -1 }); }
      nombre.replaceChildren(oculto, grupo); nombre.classList.add('casa-acceso-nombre--vivo');
      letras.forEach(function (l, i) { if (i) l.e.style.marginLeft = ((sitio[i] - sitio[0]) - (l.e.getBoundingClientRect().left - letras[0].e.getBoundingClientRect().left)) / em + 'em'; });
    }

    function medir() {
      var r = raiz.getBoundingClientRect(), e = Math.min(devicePixelRatio || 1, Math.max(2, Math.min(3, Math.sqrt(9e6 / (r.width * r.height || 1))))), s = getComputedStyle(raiz);
      razon = devicePixelRatio; ancho = r.width; alto = r.height; orilla = arriba.getBoundingClientRect().bottom - r.top;
      if (!ancho || !alto) return;
      lienzo.width = Math.round(ancho * e); lienzo.height = Math.round(alto * e); c.setTransform(e, 0, 0, e, 0, 0);
      color = {}; ['marco', 'marco-elegido', 'marco-fuerte', 'marca', 'accion', 'hoja', 'borde-linea'].forEach(function (k) { color[k] = s.getPropertyValue('--casa-' + k).trim(); });
      // El rayo cruza la orilla, a la derecha del nombre: cuatro quintas partes arriba. En pantallas angostas o de pie, donde el nombre llena el renglón, cae sobre él
      var n = nombre.getBoundingClientRect(), fin = n.right - r.left, dePie = ancho <= 720 || alto > ancho;
      var h = dePie ? Math.min((orilla - n.height * .8 - 8) / 1.061, ancho * 1.12) : Math.min(orilla * 1.115, ancho * .6, (ancho * .962 - fin - n.height * .1) / .75), w = h * .75;
      caja = { x: dePie ? ancho - w - 20 : ancho * .962 - w, y: orilla - (dePie ? n.height * .8 + h * 1.03 : h * .83), h: h, w: w, k: h / CUADRO, toca: dePie ? .98 : .83 };
      if (figura === 'plano' && planos.ancho !== ancho) { // cada plano: dónde empieza, su ancho, a qué velocidad pasa y qué tan claro es
        planos = []; planos.ancho = ancho;
        for (var i = 0, cuantos = topa(Math.round(ancho / 125), 6, 14); i < cuantos; i++) planos.push({ x: (i + azar(i * 3)) / cuantos, w: Math.min(ancho * .6, 90) + topa(ancho * .22, 60, 300) * azar(i * 7 + 1), v: (10 + 22 * azar(i * 5 + 2)) * (i % 3 ? 1 : -1), c: .16 + .26 * azar(i * 11 + 3) });
      }
      var l = marca.getBoundingClientRect(); limpia = { x: l.right - r.left + 22, y: l.bottom - r.top + 14 };  // junto al logotipo no pasa nada
      letras.forEach(function (q) { q.x = nombre.offsetLeft + q.e.offsetLeft + q.e.offsetWidth / 2; });
      raton.em = n.height; var puntos = Math.ceil(ancho / PASO) + 2; if (!agua || agua.length !== puntos) { agua = new Float32Array(puntos); sube = new Float32Array(puntos); }
      medirBoton();
    }
    function medirBoton() {
      var b = raiz.querySelector('.casa-acceso-ms'), r = raiz.getBoundingClientRect(), q = b && b.getBoundingClientRect();
      boton = q && q.width ? { x: q.left - r.left - 5, y: q.top - r.top - 5, w: q.width + 10, h: q.height + 10, r: parseFloat(getComputedStyle(b).borderTopLeftRadius) + 5 } : null;
    }

    /* La orilla es una cuerda tensa. Sólo se ve lo que sube: la hoja crece hacia el índigo y nunca se despega del nombre */
    function tocar(x, fuerza, abre) { for (var i = Math.max(1, Math.floor((x - abre * 3) / PASO)), b = Math.min(sube.length - 2, Math.ceil((x + abre * 3) / PASO)); i <= b; i++) { var q = (i * PASO - x) / abre; sube[i] += fuerza * Math.exp(-q * q); } inquieta = true; }
    function ondear(dt) {
      if (!inquieta) return;
      resto = Math.min(resto + dt, 50); var n = agua.length, i, m = 0;
      for (; resto >= 8.33; resto -= 8.33) {
        for (i = 1; i < n - 1; i++) sube[i] += .5 * (agua[i - 1] - 2 * agua[i] + agua[i + 1]) - .0016 * agua[i] - .026 * sube[i];
        for (i = 1; i < n - 1; i++) agua[i] += sube[i];
      }
      for (i = 1; i < n - 1; i++) m = Math.max(m, Math.abs(agua[i]), Math.abs(sube[i]) * 4);
      if (m < .12) { agua.fill(0); sube.fill(0); inquieta = false; }
    }
    function sobre(x) { var i = topa(x / PASO, 0, agua.length - 2), a = Math.floor(i); return Math.max(0, agua[a] + (agua[a + 1] - agua[a]) * (i - a)); }
    function linea(y0) { // la orilla, como está en este momento, de izquierda a derecha
      if (!inquieta) { c.lineTo(0, y0); c.lineTo(ancho, y0); return; }
      c.lineTo(0, y0 - Math.max(0, agua[0]));
      for (var i = 1; i < agua.length - 1; i++) c.quadraticCurveTo(i * PASO, y0 - Math.max(0, agua[i]), (i + .5) * PASO, y0 - Math.max(0, agua[i], 0) / 2 - Math.max(0, agua[i + 1]) / 2);
      c.lineTo(ancho, y0);
    }

    /* Cuánto despierta un punto del campo: la onda del último rayo y el rastro del cursor */
    function despierta(x, y, ahora) {
      var s = 0, i, d;
      for (i = 0; i < golpes.length; i++) { var g = golpes[i], v = ahora - g.desde; d = (Math.hypot(x - g.x, y - g.y) - v * .75) / 95; if (d > -1 && d < 1) s += (1 - d * d) * (1 - d * d) * g.fuerza * Math.max(0, 1 - v / 1500); }
      for (i = 0; i < rastro.length; i++) { var p = rastro[i], dx = x - p.x, dy = y - p.y; d = (dx * dx + dy * dy) / 16900; if (d < 1) s = Math.max(s, (1 - d) * (1 - d) * 1.15 * Math.max(0, 1 - (ahora - p.desde) / 900)); }
      return s > 1.3 ? 1.3 : s;
    }

    function claro(cual, a) { return cual === 'blanco' ? 'rgba(255,255,255,' + a + ')' : 'rgba(' + (cual === 'lila' ? '132,120,255,' : '101,86,253,') + a + ')'; }
    var CAMPO = {
      /* Vida: una cinta de líneas que se tuerce despacio. Un latido la recorre: sube, pica, baja y regresa */
      linea: function (ahora, entra) {
        var n = Math.round(topa(orilla / 15, 18, 34)), medio = orilla * .56, abre = orilla * .62, frente = (T * 300) % (ancho * 1.2 + 500) - 200, i, x;
        var g = c.createLinearGradient(0, 0, ancho, 0); g.addColorStop(0, claro('lila', .35)); g.addColorStop(.4, claro('lila', .95)); g.addColorStop(1, claro('lila', 1)); c.strokeStyle = g; c.lineJoin = 'round';
        for (i = 0; i < n; i++) {
          var u = i / (n - 1) - .5; c.globalAlpha = (.24 + .56 * Math.pow(1 - Math.abs(u) * 1.6, 2)) * entra; c.lineWidth = 1.25; c.beginPath(); var ax = 0, ay = 0;
          for (x = -16; x <= ancho + 16; x += Math.abs(x - frente + 20) < 130 ? 6 : 16) {
            var cinta = .16 + .84 * Math.pow(Math.sin(x * .0017 + T * .16 + .5), 2), y = medio + u * abre * cinta + orilla * .13 * Math.sin(x * .0036 - T * .42 + u * 2.4) + orilla * .06 * Math.sin(x * .0083 + T * .6 + u * 4);
            var d = (x - frente) / 24, pico = Math.exp(-d * d) - .34 * Math.exp(-(d - 1.9) * (d - 1.9)) + .2 * Math.exp(-(d + 4.4) * (d + 4.4) / 3); y -= pico * orilla * .3 * (1 - Math.abs(u) * 1.2);
            y -= despierta(x, y, ahora) * 30 * (u < 0 ? 1 : -.7);
            if (x < 0) c.moveTo(x, y); else c.quadraticCurveTo(ax, ay, (ax + x) / 2, (ay + y) / 2);
            ax = x; ay = y;
          }
          c.stroke();
        }
      },
      /* Dynamic: un mar de puntos en perspectiva. Las olas llegan a la orilla */
      punto: function (ahora, entra) {
        var cielo = orilla * .1, hondo = orilla - cielo, centro = ancho * .62, filas = 30, cubos = [[], [], [], [], [], []], f, x, corre = T * .16;
        for (f = 0; f < filas; f++) {
          var z = 1 + Math.pow((filas - 1 - f + (corre * 1.6) % 1) / filas, 1.7) * 6.2, base = cielo + hondo / z * 1.0, hueco = 46 / z, gordo = 3.1 / Math.pow(z, .72), lejos = topa((7.4 - z) / 4.6, 0, 1), id = f - Math.floor(corre * 1.6);
          var ini = Math.floor((-centro - 20) / hueco), fin = Math.ceil((ancho - centro + 20) / hueco);
          for (x = ini; x <= fin; x++) {
            var ola = Math.sin(x * .34 + T * .9 + id * .22) * .6 + Math.sin(id * .52 - T * .7 + x * .11) * .6, X = centro + (x + (id & 1) * .5) * hueco + lado * .5 / z, Y = base - (ola + .7) * 40 / z;
            if (Y > orilla - 3 || X < limpia.x && Y < limpia.y) continue;
            var s = despierta(X, Y, ahora); Y -= s * 26 / Math.sqrt(z);
            cubos[topa(Math.floor((.2 + .62 * (ola + 1.2) / 2.4 + s * .6) * lejos * 6), 0, 5)].push(X, Y, gordo * (1 + .22 * ola + s * .9) * entra);
          }
        }
        c.fillStyle = claro('lila', 1);
        cubos.forEach(function (q, nivel) { if (!q.length) return; c.globalAlpha = .16 + nivel * .16; c.beginPath(); for (var i = 0; i < q.length; i += 3) { c.moveTo(q[i] + q[i + 2], q[i + 1]); c.arc(q[i], q[i + 1], Math.max(.3, q[i + 2]), 0, TAU); } c.fill(); });
      },
      /* Comercial: planos de luz con la inclinación del filo largo del rayo. Cada uno tiene un canto y se desvanece hacia el otro lado */
      plano: function (ahora, entra) {
        var inclina = .742 * orilla;
        planos.forEach(function (p, i) {
          var total = ancho + inclina + p.w * 2, x = (p.x * total + p.v * T) % total; if (x < 0) x += total; x -= p.w; // x: su canto, abajo
          var atras = p.v > 0 ? -p.w : p.w, cerca = raton.x + (raton.y - orilla) * .742, m = x + atras / 2, dentro = Math.max(0, 1 - Math.abs(cerca - m) / (p.w * .6)) * raton.fuerza * (raton.y < orilla ? 1 : 0), s = Math.min(1, dentro * .7 + despierta(m + inclina / 2, orilla / 2, ahora) * .5);
          x += lado * (.4 + p.c * 2); var a = (p.c + s * .3) * entra, nx = .803, ny = .596, b = atras * nx; // el degradado va derecho a través del plano, no a lo largo
          var g = c.createLinearGradient(x, orilla, x + b * nx, orilla + b * ny); g.addColorStop(0, claro('lila', a)); g.addColorStop(.35, claro('morado', a * .5)); g.addColorStop(1, claro('morado', 0));
          c.globalAlpha = 1; c.fillStyle = g; c.beginPath(); c.moveTo(x, orilla); c.lineTo(x + inclina, 0); c.lineTo(x + inclina + atras, 0); c.lineTo(x + atras, orilla); c.fill();
          c.globalAlpha = Math.min(1, a * 1.5); c.strokeStyle = claro('lila', 1); c.lineWidth = 1; c.beginPath(); c.moveTo(x, orilla); c.lineTo(x + inclina, 0); c.stroke();
        });
      }
    };

    /* El rayo: liso y entero. Sus piezas sólo llegan por separado al abrir; después se mueven juntas. La luz va adentro. abajo: lo que cruza a la hoja, en morado */
    function dibujarRayo(t, paso, parado, abajo) {
      var k = caja.k, llega = parado ? 1 : sale(topa((t - 120) / (LLEGA - 120), 0, 1)), lejos = (1 - llega) * 210, gira = raton.fuerza * (parado ? 0 : 1), a = topa((t - 120) / 260, 0, 1);
      if (!a) return;
      var tx = topa((raton.x - caja.x - caja.w / 2) / ancho, -1, 1) * gira, ty = topa((raton.y - caja.y - caja.h / 2) / orilla, -1, 1) * gira;
      c.save(); c.globalAlpha = a; c.translate(caja.x + lado + 146.5 * k, caja.y + 234.7 * k); c.transform(k * (1 - Math.abs(tx) * .03), ty * .035 * k, -tx * .07 * k, k, 0, 0); c.translate(-146.5, -234.7);
      [[alta, 1], [baja, -1]].forEach(function (p, i) {
        c.save(); c.translate(.114 * (lejos * p[1] + salto), -.993 * (lejos * p[1] + salto));  // las dos corren por el mismo filo
        if (abajo) { c.fillStyle = color.marca; c.fill(p[0]); c.restore(); return; }
        // El color del logotipo, con la luz de arriba; la pieza de abajo empieza más oscura en el punto donde se tocan
        var g = i ? c.createLinearGradient(300, 150, 120, 440) : c.createLinearGradient(175, 0, 40, 290);
        g.addColorStop(0, i ? '#7466FF' : '#8B7FFF'); g.addColorStop(.55, '#6556FD'); g.addColorStop(1, i ? '#5E4EFA' : '#5443EE'); c.fillStyle = g; c.fill(p[0]);
        c.clip(p[0]);
        // Un reflejo ancho que cruza despacio
        var v = Math.sin(T * .55 + i * .9) * 190 + 40; g = c.createLinearGradient(v, 60, v + 190, 200); g.addColorStop(0, claro('blanco', 0)); g.addColorStop(.5, claro('blanco', .2)); g.addColorStop(1, claro('blanco', 0)); c.fillStyle = g; c.fillRect(-20, -20, 400, 520);
        if (gira > .01) { g = c.createRadialGradient(luzX, luzY, 0, luzX, luzY, 210); g.addColorStop(0, claro('blanco', .42 * gira)); g.addColorStop(.4, claro('blanco', .13 * gira)); g.addColorStop(1, claro('blanco', 0)); c.fillStyle = g; c.fillRect(-20, -20, 400, 520); }
        // La corriente: una luz que baja, con la cola larga
        if (paso >= 0) { var y = paso * 520 - 20; g = c.createLinearGradient(30, y - 230, 0, y + 46); g.addColorStop(0, claro('blanco', 0)); g.addColorStop(.72, claro('blanco', .55)); g.addColorStop(.86, claro('blanco', 1)); g.addColorStop(1, claro('blanco', 0)); c.fillStyle = g; c.fillRect(-20, -20, 400, 520); }
        if (carga > .01) { var q = carga * 640 - 40; g = c.createLinearGradient(20, q - 120, 0, q); g.addColorStop(0, claro('blanco', 1)); g.addColorStop(1, claro('blanco', 0)); c.fillStyle = g; c.fillRect(-20, -20, 400, 520); }
        // El canto: una línea de luz por dentro del filo
        g = c.createLinearGradient(0, 0, 260, 420); g.addColorStop(0, claro('blanco', .75)); g.addColorStop(.45, claro('blanco', .12)); g.addColorStop(1, claro('blanco', .4)); c.strokeStyle = g; c.lineWidth = 2.6 / k; c.stroke(p[0]);
        c.restore();
      });
      c.restore();
    }

    function dibujar(ahora) {
      cuadro = 0; if (razon !== devicePixelRatio) medir();  // la ventana pasó a otro monitor
      if (!ancho || !alto) return;
      if (nacio === null) { nacio = ahora; usada = ahora; }
      var parado = fijo(), t = parado ? 1e6 : ahora - nacio, dt = Math.min(ahora - (previo || ahora), 50); previo = ahora;
      var activa = estado === 'abriendo' || estado === 'cargando', prisa = atento || activa;
      var quiereVida = parado || detenido || estado === 'quieto' || (estado !== 'abriendo' && ahora - usada > DUERME) ? 0 : 1; vida += (quiereVida - vida) * (1 - Math.exp(-dt / 260)); if (Math.abs(vida - quiereVida) < .004) vida = quiereVida;
      T += dt / 1000 * vida * (estado === 'abriendo' ? 2.2 : 1);
      raton.fuerza += ((raton.hay && !parado ? 1 : 0) - raton.fuerza) * (1 - Math.exp(-dt / 90));
      lado += ((parado ? 0 : raton.fuerza * (.5 - raton.x / ancho) * 26) - lado) * (1 - Math.exp(-dt / 220));
      var sigue = 1 - Math.exp(-dt / 110), lx = (raton.x - caja.x - lado) / caja.k, ly = (raton.y - caja.y) / caja.k; luzX += (lx - luzX) * sigue; luzY += (ly - luzY) * sigue;
      var quiereCarga = estado === 'abriendo' ? 1 : 0; carga += (quiereCarga - carga) * (1 - Math.exp(-dt / 160));
      golpes = golpes.filter(function (g) { return ahora - g.desde < 1500; }); rastro = rastro.filter(function (p) { return ahora - p.desde < 900; });

      // La corriente: la primera en cuanto las piezas se tocan; las demás, después de un descanso. Con prisa casi no descansa
      if (!parado && !pulso && (primera ? t > LLEGA : quiereVida && ahora >= espera)) pulso = { desde: ahora, dura: primera ? BAJA : prisa ? 700 : PASA };
      // Al pedir la entrada llega al botón: una vez, aunque se haya pedido con el rayo ya en su lugar
      if (estado !== 'entrar') chispa = null;
      else if (chispa === null && t > LLEGA && !parado) { if (!pulso || pulso.dura !== BAJA) pulso = { desde: ahora, dura: BAJA }; chispa = pulso.desde + BAJA * .82; }
      var paso = pulso ? (ahora - pulso.desde) / pulso.dura : -1;
      if (pulso && !pulso.toco && paso > .5) { pulso.toco = true; brinca = 620; }                 // pasa por el punto: el rayo se levanta entero y vuelve
      if (pulso && !pulso.llego && paso > caja.toca * 1.05) { // cae en la orilla
        pulso.llego = true; late = ahora; var punta = caja.x + 152 * caja.k + lado; tocar(punta, estado === 'abriendo' ? 4 : 7.5, 34); golpes.push({ x: punta, y: orilla, desde: ahora, fuerza: 1 });
      }
      if (paso > 1.5) { pulso = null; paso = -1; espera = ahora + (prisa ? 260 : DESCANSA); primera = false; }
      for (var q = dt; q > 0; q -= 8) { var h = Math.min(q, 8) / 1000; brinca += (-salto * 420 - brinca * 26) * h; salto += brinca * h; }
      if (Math.abs(salto) < .05 && Math.abs(brinca) < 1) salto = brinca = 0;
      ondear(dt);

      c.clearRect(0, 0, ancho, alto);
      // Una luz pareja detrás del rayo: el índigo, un tono más claro
      var cx = caja.x + caja.w * .5 + lado * 2, cy = orilla * .42, g = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(ancho * .55, orilla)); g.addColorStop(0, claro('morado', .3)); g.addColorStop(.5, claro('morado', .1)); g.addColorStop(1, claro('morado', 0)); c.fillStyle = g; c.fillRect(0, 0, ancho, orilla);
      c.save(); c.beginPath(); c.rect(0, 0, ancho, orilla); c.clip(); CAMPO[figura](ahora, parado ? 1 : sale(topa(t / 1100, 0, 1))); c.restore();  // el campo nunca pasa a la hoja

      // La hoja sube donde la tocaron. Después, el rayo en dos superficies: arriba, el color de ERA con su luz; abajo, morado sobre la hoja
      c.fillStyle = color.hoja; if (inquieta) { c.beginPath(); c.moveTo(0, orilla + 1); linea(orilla); c.lineTo(ancho, orilla + 1); c.fill(); if (color['borde-linea'] && color['borde-linea'] !== 'transparent') { c.strokeStyle = color['borde-linea']; c.lineWidth = 1; c.beginPath(); linea(orilla - .5); c.stroke(); } }
      [0, 1].forEach(function (abajo) {
        c.save(); c.beginPath(); if (abajo) c.moveTo(0, alto); else c.moveTo(0, 0); linea(orilla); c.lineTo(ancho, abajo ? alto : 0); c.closePath(); c.clip();
        dibujarRayo(t, paso, parado, abajo); c.restore();
      });
      if (estado === 'entrar' && boton && (chispa !== null || parado)) corriente(parado ? 1e6 : ahora - chispa, ahora);
      var mueveLetras = estirar(t, dt, parado);

      if (parado) return;
      if (vida > 0 || quiereVida || pulso || primera || inquieta || mueveLetras || salto || golpes.length || rastro.length || raton.mueve || Math.abs(raton.fuerza - (raton.hay ? 1 : 0)) > .01 || Math.abs(carga - quiereCarga) > .01 || t < LLEGA || chispa !== null && ahora < chispa + 1200 || ahora - late < 900) pedir();
      raton.mueve = false;
    }

    /* Las letras crecen desde la orilla: al abrir, una tras otra; con la onda, a su paso; y las que están junto al cursor */
    function estirar(t, dt, parado) {
      var sigue = false;
      letras.forEach(function (l, i) {
        if (parado) { if (l.puesta !== 1) { l.e.style.transform = ''; l.puesta = l.s = 1; } return; }
        var meta = t < 60 + i * 55 ? 0 : 1 + sobre(l.x) * .013, d = Math.abs(raton.x - l.x) / (raton.em * .75);
        if (meta && d < 1 && raton.y > orilla - raton.em * 1.5 && raton.y < orilla + 60) meta += .3 * (1 - d * d) * (1 - d * d) * raton.fuerza;
        for (var q = dt; q > 0; q -= 8) { var h = Math.min(q, 8) / 1000; l.v += ((meta - l.s) * 260 - l.v * 17) * h; l.s += l.v * h; }
        if (Math.abs(meta - l.s) < .0008 && Math.abs(l.v) < .004) { l.s = meta; l.v = 0; } else sigue = true;
        if (Math.abs(l.s - l.puesta) > .0004) { l.puesta = l.s; l.e.style.transform = 'scaleY(' + Math.max(0, l.s).toFixed(4) + ')'; }
      });
      return sigue;
    }

    /* La corriente sale de la punta del rayo, corre por la orilla hasta arriba del botón, baja y lo rodea por los dos lados. Ahí se queda, y late con cada rayo */
    function corriente(t, ahora) {
      if (t < 0) return;
      var inicio = caja.x + 152 * caja.k, meta = boton.x + Math.min(boton.w / 2, 140), suelo = orilla + 1.5, baja = boton.y - suelo, largo = Math.abs(inicio - meta) + baja;  // meta: a dónde baja
      c.strokeStyle = c.fillStyle = color.accion; c.lineWidth = 3; c.lineCap = 'butt'; c.lineJoin = 'round';
      var u = topa(t / CORRE, 0, 1), cabeza = (1 - Math.pow(1 - u, 2)) * largo, cola = Math.max(0, topa((t - 130) / CORRE, 0, 1) * largo);
      if (cola < largo) {
        var punto = function (d) { var h = Math.abs(inicio - meta), s = inicio > meta ? -1 : 1; return d < h ? [inicio + s * d, suelo] : [meta, suelo + d - h]; };
        var p = punto(cola), q = punto(cabeza); c.beginPath(); c.moveTo(p[0], p[1]);
        if (p[1] === suelo && q[1] > suelo) c.lineTo(meta, suelo);
        c.lineTo(q[0], q[1]); c.stroke();
      }
      var v = topa((t - CORRE * .8) / RODEA, 0, 1);
      if (v > 0) {
        var golpe = ahora - late - 380, l = fijo() || v < 1 || golpe < 0 ? 0 : Math.exp(-golpe / 240) * topa(golpe / 60, 0, 1), o = l * 2.5, x0 = boton.x - o, y0 = boton.y - o, w = boton.w + 2 * o, h = boton.h + 2 * o, r = boton.r + o;
        v = sale(v); c.lineWidth = 2.5 + l * 1.5;
        [1, -1].forEach(function (s) {
          var x1 = s > 0 ? x0 + w : x0, y1 = y0 + h; // cada lado mide lo suyo: el trazo no siempre baja al centro del botón
          c.setLineDash([(2 * Math.abs(x1 - meta) + h - r * .858 + 3) * v, 1e5]);
          c.beginPath(); c.moveTo(meta - s, y0); c.lineTo(x1 - s * r, y0); c.arcTo(x1, y0, x1, y0 + r, r); c.lineTo(x1, y1 - r); c.arcTo(x1, y1, x1 - s * r, y1, r); c.lineTo(meta - s, y1); c.stroke();
        });
        c.setLineDash([]);
      }
    }
    function pedir() { if (!cuadro && vivo && !document.hidden) cuadro = requestAnimationFrame(dibujar); }
    function rehacer() { medir(); previo = 0; pedir(); }

    function mueve(ev) {
      var r = raiz.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top, ya = performance.now(), u = rastro[rastro.length - 1];
      if (raton.hay && !fijo() && agua) { // al cruzar la orilla la pulsa; al ir junto a ella la arrastra
        var dx = Math.abs(x - raton.x), dy = Math.abs(y - raton.y);
        if ((y > orilla) !== (raton.y > orilla)) tocar(x, topa(dy * .11, .8, 3.4), 24); else if (Math.abs(y - orilla) < 24 && dx) tocar(x, topa(dx * .035, 0, .9), 22);
      }
      if (y < orilla + 40 && (!u || Math.hypot(u.x - x, u.y - y) > 26)) { rastro.push({ x: x, y: y, desde: ya }); if (rastro.length > 14) rastro.shift(); }
      raton.x = x; raton.y = y; raton.hay = raton.mueve = true; usada = ya; pedir();
    }
    function toca(ev) { if (ev.clientY - raiz.getBoundingClientRect().top < orilla && !fijo()) { var r = raiz.getBoundingClientRect(), x = ev.clientX - r.left; golpes.push({ x: x, y: ev.clientY - r.top, desde: performance.now(), fuerza: .9 }); tocar(x, 1.8, 40); } mueve(ev); }
    function sale_() { raton.hay = false; pedir(); }
    function suelta(ev) { if (ev.pointerType === 'touch') sale_(); }
    function atiende() { atento = !!raiz.querySelector('.casa-acceso-ms:is(:hover,:focus-visible)'); usada = performance.now(); pedir(); }
    function visto() { previo = 0; usada = performance.now(); pedir(); }
    function vuelve(ev) { if (ev.persisted && estado === 'abriendo') poner(antes); }  // se regresó de la página de Microsoft sin entrar
    function poner(e) { if (estado !== 'abriendo') antes = estado; estado = e; avisar(raiz, e); usada = performance.now(); if (pausa) pausa.hidden = e === 'quieto'; medirBoton(); pedir(); }
    function pulsa() { detenido = !detenido; usada = performance.now(); rotular(); pedir(); }
    function rotular() {
      if (!pausa) return;
      pausa.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="' + (detenido ? 'M4.5 2.5v11l9-5.5z' : 'M4 3h3v10H4zM9 3h3v10H9z') + '"/></svg><span></span>';
      pausa.lastChild.textContent = detenido ? 'Mover otra vez' : 'Detener el movimiento';
    }
    // Si la ventana pasa a otro monitor mientras nada se mueve, también se vuelve a trazar: el rayo siempre está nítido
    function otra() { if (escala) { escala.removeEventListener('change', otra); rehacer(); } escala = matchMedia('(resolution:' + (devicePixelRatio || 1) + 'dppx)'); escala.addEventListener('change', otra); }
    // Todo lo que escucha, para poder quitarlo igual
    var oye = [[raiz, 'pointermove', mueve], [raiz, 'pointerdown', toca], [raiz, 'pointerleave', sale_], [raiz, 'pointerup', suelta], [raiz, 'pointercancel', suelta], [document, 'visibilitychange', visto], [window, 'pageshow', vuelve], [quieto, 'change', rehacer], [fuerte, 'change', rehacer]].concat(ATIENDE.map(function (k) { return [raiz, k, atiende]; }), pausa ? [[pausa, 'click', pulsa]] : []);
    oye.forEach(function (o) { o[0].addEventListener(o[1], o[2], { passive: true }); });
    var ve = new ResizeObserver(rehacer); ve.observe(raiz); ve.observe(arriba);
    var tema = new MutationObserver(rehacer); tema.observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme', 'data-theme'] });
    rotular(); otra();
    function empezar() { if (!vivo) return; if (!letras.length) partir(); rehacer(); }
    empezar(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(rehacer);
    return {
      estado: poner,
      quitar: function () {
        vivo = false; if (cuadro) cancelAnimationFrame(cuadro); cuadro = 0; ve.disconnect(); tema.disconnect(); escala.removeEventListener('change', otra); oye.forEach(function (o) { o[0].removeEventListener(o[1], o[2]); });
        nombre.textContent = nombre.getAttribute('data-nombre'); nombre.classList.remove('casa-acceso-nombre--vivo');
      }
    };
  }

  function estado(nombre) {
    var raiz = document.querySelector('.casa-acceso');
    if (!raiz) return;
    if (!montado) {
      try { montado = puede(raiz) ? montar(raiz) : null; } catch (falla) { console.warn('La entrada se queda quieta:', falla); }
      if (!montado) montado = { estado: function (e) { avisar(raiz, e); }, quitar: function () {} };
    }
    montado.estado(nombre);
  }

  /* De la entrada al sistema. Se copia lo que se ve, se hace el cambio y la copia se quita encima de él sin tapar lo que se pulsa. Devuelve lo que devuelva cambio */
  function a_la_vista(quien) {
    var e = quien && document.querySelector(quien), r = e && e.getBoundingClientRect();
    return r && r.width && r.height && r.right > 0 && r.bottom > 0 && Number(getComputedStyle(e).opacity) > .5 ? r : null;
  }
  function pieza(que, clase) { var e = document.createElement(que); e.className = clase; return e; }
  function abrir(cambio, op) {
    var raiz = document.querySelector('.casa-acceso'), arriba = raiz && raiz.querySelector('.casa-acceso-arriba'), r = arriba && arriba.getBoundingClientRect();
    function cerrar() { if (montado) montado.quitar(); montado = null; }
    if (!r || !r.height || document.hidden || !raiz.animate || !puede(raiz)) { cerrar(); return cambio(); }
    var telon = pieza('div', 'casa-acceso-telon'), hoja = pieza('i', 'casa-acceso-telon-hoja'), marco = pieza('i', 'casa-acceso-telon-marco'), foto = pieza('canvas', ''), nombre = pieza('b', 'casa-acceso-telon-nombre');
    var logo = raiz.querySelector('.casa-acceso-logo').cloneNode(), l = raiz.querySelector('.casa-acceso-logo').getBoundingClientRect(), de = raiz.querySelector('.casa-acceso-nombre'), n = de.getBoundingClientRect(), lienzo = raiz.querySelector('.casa-acceso-lienzo'), e = lienzo.width / (lienzo.clientWidth || 1), breve = matchMedia('(prefers-reduced-motion:reduce)').matches;
    foto.width = lienzo.width; foto.height = Math.round(r.height * e); if (lienzo.width) foto.getContext('2d').drawImage(lienzo, 0, 0);
    marco.style.height = foto.style.height = r.height + 'px'; marco.style.top = r.top + 'px'; marco.append(foto);
    nombre.textContent = de.getAttribute('data-nombre'); nombre.style.fontSize = getComputedStyle(de).fontSize; nombre.style.left = n.left + 'px'; nombre.style.top = n.top + 'px';
    logo.className = 'casa-acceso-telon-logo'; logo.style.left = l.left + 'px'; logo.style.top = l.top + 'px'; logo.style.height = l.height + 'px';
    telon.setAttribute('aria-hidden', 'true'); telon.append(hoja, marco, logo, nombre); document.body.append(telon);
    var fin = function () { telon.remove(); }, sale_de = 'cubic-bezier(.22,1,.36,1)', dado;
    try { dado = cambio(); } catch (falla) { fin(); throw falla; } finally { cerrar(); }
    if (breve) { telon.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: 'forwards' }).onfinish = fin; return dado; }
    var hasta = a_la_vista(op && op.marco), sube = Math.min(0, (hasta ? hasta.bottom : 60) - r.bottom);
    // Cada uno a su lugar en el menú; si ahí no se ve (en el teléfono el menú está cerrado), sube con el índigo
    function viaja(que, desde, donde, alto) {
      var meta = a_la_vista(donde), k = meta && meta.height * alto / desde.height;
      que.animate([{ transform: 'none' }, { transform: meta ? 'translate(' + (meta.left - desde.left) + 'px,' + (meta.top + meta.height * (1 - alto) / 2 - desde.top) + 'px) scale(' + k + ')' : 'translateY(' + sube + 'px)' }], { duration: 440, easing: sale_de, fill: 'forwards' });
      que.animate([{ opacity: 1 }, { opacity: meta ? 1 : 0, offset: meta ? .6 : .5 }, { opacity: 0 }], { duration: 440, fill: 'forwards' });
    }
    hoja.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' });
    foto.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
    marco.animate([{ transform: 'none' }, { transform: 'translateY(' + sube + 'px)' }], { duration: 440, easing: sale_de, fill: 'forwards' });
    marco.animate([{ opacity: 1 }, { opacity: 1, offset: .5 }, { opacity: 0 }], { duration: 440, fill: 'forwards' }).onfinish = fin;
    viaja(nombre, n, op && op.nombre, .8); viaja(logo, l, op && op.logo, 1);
    setTimeout(fin, 900);
    return dado;
  }
  window.casaAcceso = Object.freeze({ version: '3.0.1', estado: estado, abrir: abrir });
  var hay = document.querySelector('.casa-acceso'); if (hay && !hay.hidden) estado('cargando');
})();
