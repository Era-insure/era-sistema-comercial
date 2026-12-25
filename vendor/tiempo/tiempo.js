/*
 * Máquina del tiempo de los sistemas de ERA (ver CONTRATO.md). Expone window.eraTiempo.
 * Sin dependencias. Cumple la política de seguridad de contenido de los fronts: sin estilos ni código en el HTML.
 * Tiene cuatro partes. Ninguna sabe qué es un siniestro ni una oportunidad: eso lo dice cada sistema al llamarlas.
 *   - crear:       la cinta. Elegir un día, recorrerlo, comparar y volver a hoy;
 *   - comparar:    el cuadre de dos fotos. No toca la página, así que también se prueba sin navegador;
 *   - comparacion: la vista de ese cuadre (cuánto, por qué y quién);
 *   - historia:    los pasos de un registro dentro de su ficha.
 * El diseño y los textos exactos están en DISENO.md.
 */
(function (raiz) {
  'use strict';

  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var ESPERA_ARRASTRE = 140;   // milisegundos sin mover el control antes de leer el día
  var ANCHO_BARRA = 5;         // 3 píxeles de barra y 2 de separación: con más días que barras, cada una junta varios
  var MEDIO_AGARRE = 14;       // el centro del agarre no recorre todo el ancho: la gráfica se mete esto por lado

  /* ---------- Días: siempre texto AAAA-MM-DD, sin zona. Así ningún cálculo se recorre por la hora del equipo ---------- */
  function esDia(t) {
    if (typeof t !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t)) { return false; }
    var d = new Date(t + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === t;
  }
  function numeroDeDia(t) { return Math.round(Date.parse(t + 'T00:00:00Z') / 86400000); }
  function diaDeNumero(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
  function sumarDias(t, n) { return diaDeNumero(numeroDeDia(t) + n); }
  function largo(t) {
    var p = t.split('-');
    return Number(p[2]) + ' de ' + MESES[Number(p[1]) - 1] + ' de ' + p[0];
  }
  function conSemana(t) { return SEMANA[new Date(t + 'T00:00:00Z').getUTCDay()] + ' ' + largo(t); }
  // El día del negocio de una hora UTC. La Ciudad de México no cambia de horario desde 2022, pero la zona lo sabe mejor que una resta
  function diaMexico(fecha) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha ? new Date(fecha) : new Date());
  }
  function horaMexico(fecha) {
    return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(fecha));
  }
  function plural(n, uno, varios) { return n.toLocaleString('es-MX') + ' ' + (n === 1 ? uno : varios); }
  function ultimoDelMes(a, m) { return new Date(Date.UTC(a, m, 0)).getUTCDate(); }
  // El mismo día del mes anterior; si ese mes es más corto, su último día
  function mesAnterior(t) {
    var p = t.split('-').map(Number), a = p[1] === 1 ? p[0] - 1 : p[0], m = p[1] === 1 ? 12 : p[1] - 1;
    return a + '-' + String(m).padStart(2, '0') + '-' + String(Math.min(p[2], ultimoDelMes(a, m))).padStart(2, '0');
  }
  // «10 al 13 de agosto de 2026»: el mes y el año sólo se repiten si cambian
  function tramo(de, a) {
    var p = de.split('-'), q = a.split('-');
    if (p[0] !== q[0]) { return largo(de) + ' al ' + largo(a); }
    return Number(p[2]) + (p[1] !== q[1] ? ' de ' + MESES[Number(p[1]) - 1] : '') + ' al ' + largo(a);
  }

  /* ---------- Cuadre: por qué cambió una cifra entre dos fotos ---------- */
  // Quita el ruido de la suma sin perder un centavo aunque la medida vaya en miles. «+ 0» quita el cero negativo, que se leería «-0»
  function limpio(x) { return Math.round(x * 1e5) / 1e5 + 0; }
  function vacio(x) { return x === null || x === undefined || x === ''; }
  function iguales(a, b) {
    if (vacio(a) && vacio(b)) { return true; }
    if (typeof a === 'number' && typeof b === 'number') { return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b)); }  // sólo el ruido de la cuenta
    if (a && b && typeof a === 'object' && typeof b === 'object') { return JSON.stringify(a) === JSON.stringify(b); }
    return a === b;
  }

  /*
   * comparar(antes, despues, { llave, nombre, tipo, campos, medidas, filtro })
   *   campos:  [{ clave, nombre, valor(registro) }]
   *   medidas: [{ clave, nombre, unidad, conteo, aporta(registro) → número, o null si el registro no cuenta; total(lista) → número }]
   *     total es la función con la que el tablero calcula esa cifra. El cuadre se compara contra ella, no contra sí mismo.
   *     conteo es verdadero si la cifra cuenta registros: ahí nada sube ni baja, sólo entra o sale.
   *     tolerancia es la diferencia que todavía cuadra: un centavo (0.01). Si la medida va en miles, 0.00001.
   *   filtro(registro) → verdadero si pasa los filtros de la pantalla (opcional). Las dos listas llegan completas: si llegaran ya filtradas,
   *     un registro que cambió de responsable saldría como eliminado o como nuevo, y es falso.
   *   version(registro) → hora de la versión leída (opcional). Si es la misma en las dos fechas, nadie editó el registro.
   *   medidas[].siNadieLoEdita(antes, despues) → lo que ese registro aportaría en la segunda fecha si nadie lo hubiera tocado (opcional), con el
   *     mismo trato que aporta. Con eso se separa lo que movió una edición de lo que movió la fecha, un catálogo u otro registro.
   *   campos[].siNadieLoEdita(antes, despues) → lo mismo para un dato que el sistema calcula (opcional).
   *   pasaSiNadieLoEdita(antes, despues) → si pasaría el filtro en la segunda fecha sin que nadie lo hubiera tocado (opcional). Hace falta cuando el
   *     filtro también depende de la fecha; sin ella sólo se separa la causa de los que pasan el filtro en las dos.
   * Devuelve { cuadre: [...], cambios: [...] }. En cada renglón del cuadre:
   *   inicial + entra − sale + sube − baja = final, y diferencia = final − cifra del tablero.
   */
  function comparar(antes, despues, cfg) {
    var medidas = cfg.medidas || [], campos = cfg.campos || [], pasa = cfg.filtro || function () { return true; };
    function porLlave(lista) {
      var m = new Map();
      (lista || []).forEach(function (r) {
        var k = String(cfg.llave(r));
        if (m.has(k)) { throw new Error('Dos registros con la misma llave: ' + k); }  // sumaría de más sin avisar
        m.set(k, r);
      });
      return m;
    }
    var A = porLlave(antes), B = porLlave(despues), llaves = Array.from(new Set(Array.from(A.keys()).concat(Array.from(B.keys()))));
    var cuadre = medidas.map(function (m) {
      return { clave: m.clave, nombre: m.nombre, unidad: m.unidad || '', conteo: !!m.conteo, tolerancia: m.tolerancia || 0.01, inicial: 0, entra: 0, sale: 0, sube: 0, baja: 0, final: 0, diferencia: 0, registros: [] };
    });
    var cambios = [];
    llaves.forEach(function (k) {
      var a = A.get(k), b = B.get(k), efecto = {}, tocado = false, enA = a !== undefined && pasa(a), enB = b !== undefined && pasa(b);
      if (!enA && !enB) { return; }
      medidas.forEach(function (m, i) {
        var va = enA ? m.aporta(a) : null, vb = enB ? m.aporta(b) : null, c = cuadre[i];
        if (va !== null && va !== undefined) { c.inicial += va; } else { va = null; }
        if (vb === undefined) { vb = null; }
        if (va === null && vb === null) { return; }
        var delta = (vb || 0) - (va || 0), clase = null;
        if (va === null) { c.entra += vb; clase = 'entra'; }
        else if (vb === null) { c.sale += va; clase = 'sale'; }
        else if (!iguales(va, vb)) { if (delta > 0) { c.sube += delta; clase = 'sube'; } else { c.baja -= delta; clase = 'baja'; } }
        if (!clase) { return; }
        efecto[m.clave] = { clase: clase, antes: va, despues: vb, delta: limpio(delta), sinEdicion: null }; c.registros.push(k); tocado = true;
        // ¿Lo movió una edición? Se responde con la cuenta, no con que haya pasos: alguien pudo editar otra cosa ese mismo tiempo
        if (m.siNadieLoEdita && a !== undefined && b !== undefined && (cfg.pasaSiNadieLoEdita || (enA && enB))) {
          var solo = !cfg.pasaSiNadieLoEdita || cfg.pasaSiNadieLoEdita(a, b) ? m.siNadieLoEdita(a, b) : null; if (solo === undefined) { solo = null; }
          // Si sin la edición seguiría contando, salió por la edición; si no contaría, entró por ella
          efecto[m.clave].sinEdicion = iguales(solo, vb) ? 'todo' : vb === null || solo === null || iguales(solo, va) ? null : 'parte';
        }
      });
      var distintos = [];
      if (a !== undefined && b !== undefined) {
        campos.forEach(function (f) {
          var x = f.valor(a), y = f.valor(b);
          if (iguales(x, y)) { return; }
          var d = { campo: f.clave, nombre: f.nombre, antes: vacio(x) ? null : x, despues: vacio(y) ? null : y };
          if (f.siNadieLoEdita && iguales(f.siNadieLoEdita(a, b), y)) { d.sinEdicion = true; }
          distintos.push(d);
        });
      }
      var claseRegistro = a === undefined ? 'nuevo' : b === undefined ? 'quitado' : 'cambio';
      if (claseRegistro === 'cambio' && !distintos.length && !tocado) { return; }
      var va = a !== undefined && cfg.version ? cfg.version(a) : null, vb = b !== undefined && cfg.version ? cfg.version(b) : null;
      cambios.push({ llave: k, tipo: cfg.tipo || '', nombre: cfg.nombre(b === undefined ? a : b), clase: claseRegistro, campos: distintos, efecto: efecto,
        editado: vacio(va) || vacio(vb) ? null : va !== vb, antes: a, despues: b });
    });
    cuadre.forEach(function (c, i) {
      var armado = c.inicial + c.entra - c.sale + c.sube - c.baja;
      var tablero = medidas[i].total ? medidas[i].total((despues || []).filter(pasa)) : armado;
      var alInicio = medidas[i].total ? medidas[i].total((antes || []).filter(pasa)) : c.inicial;
      // Una diferencia al inicio también se enseña: el final podría cuadrar por casualidad
      c.diferencia = limpio(armado - tablero);
      c.diferenciaInicial = limpio(c.inicial - alInicio);
      ['inicial', 'entra', 'sale', 'sube', 'baja'].forEach(function (x) { c[x] = limpio(c[x]); });
      c.final = limpio(armado);
      c.cuadraInicio = Math.abs(c.diferenciaInicial) < c.tolerancia;
      c.cuadra = Math.abs(c.diferencia) < c.tolerancia && c.cuadraInicio;
    });
    // Primero lo que más mueve la primera cifra; sin efecto, al final y por nombre
    var principal = medidas.length ? medidas[0].clave : null;
    function peso(x) { return principal && x.efecto[principal] ? Math.abs(x.efecto[principal].delta) : -1; }
    cambios.sort(function (x, y) { return peso(y) - peso(x) || String(x.nombre).localeCompare(String(y.nombre), 'es'); });
    return { cuadre: cuadre, cambios: cambios };
  }

  /* Junta los pasos (quién y cuándo) con los cambios de la comparación. Un cambio sin paso se queda sin persona: no se deduce */
  function unirPasos(cambios, pasos) {
    var por = new Map();
    (pasos || []).forEach(function (p) { var k = p.tipo + '|' + p.id; if (!por.has(k)) { por.set(k, []); } por.get(k).push(p); });
    return cambios.map(function (c) { return Object.assign({}, c, { pasos: por.get(c.tipo + '|' + c.llave) || [] }); });
  }

  /* Junta los días en barras: una por día si caben, o varios días por barra. Cada una recuerda su último día con cambios */
  function agrupar(dias, primero, ultimo, ancho) {
    var desde = numeroDeDia(primero), total = numeroDeDia(ultimo) - desde + 1;
    var porBarra = Math.max(1, Math.ceil(total * ANCHO_BARRA / Math.max(ancho, ANCHO_BARRA)));
    var barras = [];
    for (var i = 0; i < Math.ceil(total / porBarra); i++) { barras.push({ desde: i * porBarra, hasta: Math.min(total, (i + 1) * porBarra) - 1, cambios: 0, ultimo: null }); }
    dias.forEach(function (d) {
      var n = numeroDeDia(d.dia) - desde, b = n >= 0 && n < total ? barras[Math.floor(n / porBarra)] : null;
      if (b && d.cambios > 0) { b.cambios += d.cambios; b.ultimo = b.ultimo === null ? n : Math.max(b.ultimo, n); }
    });
    return { barras: barras, porBarra: porBarra, total: total };
  }

  /* Los meses que caben debajo de la línea, con 88 píxeles entre inicios. Enero dice el año */
  function mesesVisibles(primero, ultimo, ancho) {
    var base = numeroDeDia(primero), total = numeroDeDia(ultimo) - base + 1;
    if (ancho < 420 || total < 62) { return []; }
    var porMes = ancho * 30.4 / total, salto = [1, 2, 3, 4, 6].find(function (s) { return s * porMes >= 88; }) || 12, salida = [];
    var a = Number(primero.slice(0, 4)), m = Number(primero.slice(5, 7)) + 1;
    for (;; m++) {
      if (m > 12) { m = 1; a++; }
      var dia = a + '-' + String(m).padStart(2, '0') + '-01'; if (dia > ultimo) { return salida; }
      if ((m - 1) % salto === 0) { salida.push({ x: (numeroDeDia(dia) - base) / (total - 1) * ancho, texto: m === 1 ? 'enero de ' + a : MESES[m - 1] }); }
    }
  }

  /* ---------- Piezas de la página ---------- */
  function nodo(tag, atributos, hijos) {
    var e = document.createElement(tag);
    Object.keys(atributos || {}).forEach(function (k) {
      var v = atributos[k];
      if (v === null || v === undefined || v === false) { return; }
      if (k === 'texto') { e.textContent = v; } else if (k.slice(0, 2) === 'on') { e.addEventListener(k.slice(2), v); } else { e.setAttribute(k, v === true ? '' : v); }
    });
    (hijos || []).forEach(function (h) { if (h !== null && h !== undefined && h !== false && h !== '') { e.append(h); } });
    return e;
  }
  function svg(tag, atributos) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(atributos).forEach(function (k) { e.setAttribute(k, atributos[k]); });
    return e;
  }
  var TRAZOS = { anterior: 'M10 3.5 5.5 8l4.5 4.5', siguiente: 'M6 3.5 10.5 8 6 12.5', reproducir: 'M5 3.2v9.6L12.6 8z', pausar: 'M5.2 3.5v9M10.8 3.5v9' };
  function icono(nombre) {
    var s = svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', focusable: 'false', class: 'era-t-icono' });
    s.appendChild(svg('path', { d: TRAZOS[nombre], fill: nombre === 'reproducir' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return s;
  }
  function enlace(texto, alPulsar, mas) { return nodo('button', Object.assign({ type: 'button', class: 'era-c-enlace', texto: texto, onclick: alPulsar }, mas || {})); }
  function reducido() { return !!(raiz.matchMedia && raiz.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  // El fundido es el de la biblioteca común. Sin ella el cambio se aplica igual, sin movimiento
  function fundir(cambio, zona) { return raiz.eraMovimiento ? raiz.eraMovimiento.fundido(cambio, zona) : Promise.resolve(cambio()); }

  /* ---------- La cinta ---------- */
  /*
   * crear({ raiz, boton, leerDias, ver, comparar, direccion, alAbrir, alCerrar })
   *   boton:      «Ver otro día» (opcional). Se oculta mientras la cinta está abierta.
   *   leerDias()  → promesa con { primer_dia, completa_desde, hoy, dias: [{ dia, cambios }] }
   *   ver(dia, modo) → promesa: el sistema lee y pinta ese día. dia es null cuando se vuelve a hoy.
   *   comparar(de, a, modo) → promesa: el sistema lee las dos fechas y pinta la comparación (opcional: sin ella no hay botón).
   *     modo trae { arrastrando, reproduciendo, unDia, vigente() }. Arrastrando o reproduciendo no hay fundidos.
   *     Con vigente() en falso la persona ya eligió otro día y no se debe pintar.
   *     unDia es verdadero si se preguntó por lo que cambió en un solo día, el segundo.
   *   direccion: en falso no escribe el día en la dirección de la página.
   * Devuelve { arrancar, abrir, cerrar, ir, comparar, dejarDeComparar, repetir, releer, dia, diaDeFicha, hasta, modo, enPasado, datos }.
   *   arrancar() se llama una vez, con la página lista: abre el día que diga la dirección.
   */
  function crear(cfg) {
    var datos = null, abierta = false, pedido = 0, reloj = null, reproduciendo = false, observador = null, ultimoFoco = null, editando = false, abriendo = null;
    var conCambios = [], barras = [], fallido = null, regreso = null, pulsado = null, tecleo = false, relojCierre = null;
    var visto = { modo: 'hoy', dia: null, de: null, a: null, unDia: false };  // lo que enseña la página: el último día o comparación que sí se leyó
    var rotulado = visto;  // lo que pidió la persona y enseña la cinta: se adelanta a la página mientras se lee
    var enCamino = false;  // hay una lectura sin terminar: la página podría ya no estar en «visto», aunque la cinta diga lo mismo

    var btDia = nodo('button', { type: 'button', class: 'era-t-dia', onclick: editarFecha });
    var fecha = nodo('input', { type: 'date', class: 'era-t-fecha', hidden: true, 'aria-label': 'Escribir la fecha', onkeydown: teclaDeLaFecha, onchange: function () { if (!tecleo) { aplicarFecha(true); } }, onblur: function () { aplicarFecha(false); } });
    var elEstado = nodo('p', { class: 'era-t-estado' });
    var voz = nodo('p', { class: 'era-t-voz', role: 'status' });
    var grafica = svg('svg', { class: 'era-t-barras', 'aria-hidden': 'true' });
    var parcial = nodo('div', { class: 'era-t-parcial', 'aria-hidden': 'true', hidden: true });
    var globo = nodo('div', { class: 'era-t-globo', 'aria-hidden': 'true', hidden: true });
    var marcas = nodo('div', { class: 'era-t-marcas', 'aria-hidden': 'true' });
    var control = nodo('input', { type: 'range', class: 'era-t-control', min: 0, max: 0, step: 1, 'aria-label': 'Día que se está viendo', oninput: alArrastrar, onchange: alSoltar, onkeydown: teclaDelControl,
      onpointerdown: alPulsar, onpointermove: alSenalar, onpointerup: function () { if (pulsado) { pulsado.suelto = true; } }, onpointerleave: sinSenalar, onpointercancel: alCancelar });
    function solo(nombre, texto, alPulsarlo) { return nodo('button', { type: 'button', class: 'era-t-boton era-t-solo-icono', 'aria-label': texto, title: texto, onclick: alPulsarlo }, [icono(nombre)]); }
    var btAnterior = solo('anterior', 'Cambio anterior', function () { detener(); irAlCambio(-1); });
    var btSiguiente = solo('siguiente', 'Cambio siguiente', function () { detener(); irAlCambio(1); });
    var btReproducir = solo('reproducir', 'Reproducir los cambios', function () { if (reproduciendo) { detener(); } else { reproducir(); } });
    var btComparar = nodo('button', { type: 'button', class: 'era-t-boton', hidden: !cfg.comparar, onclick: function (e) { if (e.detail > 1) { return; }  /* el segundo de un doble clic la cerraría */ detener(); if (rotulado.modo === 'comparar') { dejarDeComparar(); } else { compararDesdeAqui(); } } });
    var btHoy = nodo('button', { type: 'button', class: 'era-t-boton', onclick: function () { cerrar(); } });
    var linea = nodo('div', { class: 'era-t-linea' }, [btReproducir, nodo('div', { class: 'era-t-pista' }, [grafica, control, parcial, marcas, globo])]);
    var nota = nodo('p', { class: 'era-t-nota', hidden: true, texto: 'La historia empieza hoy. Mañana podrás ver cómo quedó este día.' });
    var cuerpo = nodo('div', { class: 'era-t-cuerpo' }, [
      nodo('div', { class: 'era-t-cuando' }, [btAnterior, nodo('div', { class: 'era-t-rotulo' }, [btDia, fecha, elEstado]), btSiguiente]),
      linea, nota, nodo('div', { class: 'era-t-acciones' }, [btComparar, btHoy])
    ]);
    var caja = nodo('section', { class: 'era-tiempo', 'aria-label': 'Ver otro día', hidden: true }, [cuerpo, voz]);
    cfg.raiz.appendChild(caja);
    caja.addEventListener('click', function (e) { if (!abierta) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);  // mientras se desvanece ya no responde
    caja.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented) { return; }
      e.preventDefault();  // un nivel a la vez
      if (reproduciendo) { detener(); } else if (rotulado.modo === 'comparar') { dejarDeComparar(); } else { cerrar(); }
    });
    // Escape también deja de comparar con el foco en la comparación, no sólo en la cinta
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.defaultPrevented && abierta && visto.modo === 'comparar' && e.target.closest && e.target.closest('.era-c')) { e.preventDefault(); btComparar.focus({ preventScroll: true }); dejarDeComparar(); } });
    document.addEventListener('visibilitychange', function () { if (document.hidden) { detener(); } });

    function indice(dia) { return numeroDeDia(dia) - numeroDeDia(datos.primer_dia); }
    function diaDelControl() { return sumarDias(datos.primer_dia, Number(control.value)); }
    function acotar(dia) { return dia < datos.primer_dia ? datos.primer_dia : dia > datos.hoy ? datos.hoy : dia; }
    function cambiosDe(dia) { var d = datos.dias.find(function (x) { return x.dia === dia; }); return d ? d.cambios : 0; }
    function textoCambios(dia) { if (dia === datos.primer_dia) { return 'Aquí empieza la historia'; } var n = cambiosDe(dia); return n ? plural(n, 'cambio', 'cambios') + ' ese día' : 'Sin cambios ese día'; }
    function punta(v) { return v.modo === 'comparar' ? (v.unDia ? v.a : v.de) : v.modo === 'hoy' ? datos.hoy : v.dia; }  // el día donde va la aguja
    function verDia(dia) { return dia >= datos.hoy ? { modo: 'hoy', dia: null } : { modo: 'pasado', dia: dia }; }
    // Al comparar, mover la línea cambia la primera fecha (o el día, si se preguntó por uno solo). Nunca llega a la segunda
    function aDonde(dia) {
      if (rotulado.modo !== 'comparar') { return verDia(dia); }
      if (rotulado.unDia) { dia = dia <= datos.primer_dia ? sumarDias(datos.primer_dia, 1) : dia; return { modo: 'comparar', de: sumarDias(dia, -1), a: dia, unDia: true }; }
      return { modo: 'comparar', de: dia >= rotulado.a ? sumarDias(rotulado.a, -1) : dia, a: rotulado.a, unDia: false };
    }
    function igual(v, w) { return v.modo === w.modo && (v.modo === 'hoy' || (v.modo === 'pasado' ? v.dia === w.dia : v.de === w.de && v.a === w.a && !!v.unDia === !!w.unDia)); }

    /* Lo que responde al instante, aunque la lectura tarde: la fecha, la aguja, las barras y los botones */
    function rotular(v) {
      rotulado = v;
      var dia = punta(v), fin = v.modo === 'comparar' ? v.a : dia, n = cambiosDe(dia), texto = textoCambios(dia), maximo = Number(control.max);
      btDia.textContent = dia === datos.hoy && v.modo !== 'comparar' ? 'Hoy' : largo(dia);
      btDia.setAttribute('aria-label', btDia.textContent + '. Elegir otra fecha');
      control.value = indice(dia);
      control.setAttribute('aria-valuetext', conSemana(dia) + '. ' + texto);
      caja.dataset.modo = v.modo;
      var desde = v.modo === 'comparar' ? indice(v.de) : 0, hasta = indice(fin);
      caja.style.setProperty('--era-t-desde', String(maximo ? desde / maximo : 0));
      caja.style.setProperty('--era-t-avance', String(maximo ? hasta / maximo : 1));
      Array.prototype.forEach.call(grafica.children, function (r) {
        var b = barras[Number(r.dataset.barra)];
        r.classList.toggle('era-t-despues', b.desde > hasta || (v.modo === 'comparar' && b.hasta <= desde));
      });
      // Los cambios de un día se pulsan: llevan a lo que cambió. El primer día no tiene contra qué compararse
      if (v.modo === 'hoy') { elEstado.textContent = datos.primer_dia === datos.hoy ? '' : 'Arrastra la línea o elige una fecha'; }
      else if (n && cfg.comparar && dia > datos.primer_dia && !(v.modo === 'comparar' && v.unDia)) {
        if (!elEstado.firstChild || elEstado.firstChild.nodeType !== 1) { elEstado.replaceChildren(nodo('button', { type: 'button', class: 'era-t-liga', onclick: verCambiosDelDia })); }
        elEstado.firstChild.textContent = texto;
      } else { elEstado.textContent = texto; }
      btAnterior.disabled = !vecino(dia, -1, v); btSiguiente.disabled = !vecino(dia, 1, v);
      btReproducir.disabled = v.modo === 'comparar';
      btComparar.textContent = v.modo === 'comparar' ? 'Dejar de comparar' : 'Comparar';
      btHoy.textContent = v.modo === 'hoy' ? 'Cerrar' : 'Volver a hoy';
      btHoy.classList.toggle('era-t-principal', v.modo !== 'hoy');
    }
    function pintarReproducir() {
      var texto = reproduciendo ? 'Pausar' : 'Reproducir los cambios';
      btReproducir.replaceChildren(icono(reproduciendo ? 'pausar' : 'reproducir')); btReproducir.setAttribute('aria-label', texto); btReproducir.title = texto;
    }
    function medir() { document.documentElement.style.setProperty('--era-t-alto', Math.ceil(caja.getBoundingClientRect().height) + 'px'); }
    function pintarBarras() {
      if (!datos || caja.hidden) { return; }
      medir();  // la página deja libre lo que la cinta ocupa de verdad: cambia con el ancho, el tamaño de letra y el renglón de falla
      var ancho = control.clientWidth - 2 * MEDIO_AGARRE, total = Number(control.max) + 1;
      if (ancho > 0 && total > 1) {
        var g = agrupar(datos.dias, datos.primer_dia, datos.hoy, ancho), grueso = ancho / total >= 16 ? 8 : 3;
        var mayor = Math.max.apply(null, g.barras.map(function (b) { return b.cambios; }).concat([1]));
        barras = g.barras;
        grafica.replaceChildren.apply(grafica, barras.map(function (b, i) {
          if (!b.cambios) { return null; }
          // Raíz cuadrada: un día de carga masiva no aplana a los demás. La cifra exacta se lee en el estado
          var h = Math.max(4, Math.round(Math.sqrt(b.cambios / mayor) * 30));
          b.x = (b.desde + b.hasta) / 2 / (total - 1) * ancho;
          var r = svg('rect', { x: Math.round(b.x - grueso / 2), y: 32 - h, width: grueso, height: h });
          r.dataset.barra = i; return r;
        }).filter(Boolean));
        marcas.replaceChildren(nodo('span', { texto: largo(datos.primer_dia) }));
        var ocupado = marcas.firstChild.getBoundingClientRect().width + 20;
        mesesVisibles(datos.primer_dia, datos.hoy, ancho).forEach(function (m) {
          if (m.x < ocupado || m.x > ancho - 96) { return; }
          var s = nodo('span', { texto: m.texto }); s.style.left = Math.round(m.x) + 'px'; marcas.append(s);
        });
        marcas.append(nodo('span', { texto: 'Hoy' }));
        var antes = datos.completa_desde && datos.completa_desde > datos.primer_dia ? indice(acotar(datos.completa_desde)) : 0;
        parcial.hidden = !antes; parcial.style.width = Math.round(antes / (total - 1) * ancho) + 'px';
      }
      rotular(rotulado);
    }

    /* Señalar una barra enseña su texto; pulsarla lleva a su último día con cambios */
    function barraEn(evento) {
      var r = control.getBoundingClientRect(), x = evento.clientX - r.left - MEDIO_AGARRE, cerca = null;
      barras.forEach(function (b, i) { if (b.cambios && Math.abs(b.x - x) <= 4 && (cerca === null || Math.abs(b.x - x) < Math.abs(barras[cerca].x - x))) { cerca = i; } });
      return cerca;
    }
    function alPulsar(e) { pulsado = { x: e.clientX, barra: barraEn(e), movido: false, suelto: false, antes: rotulado }; }
    // El dedo empezó en la línea, pero iba a desplazar la página: el navegador ya movió el control, así que el día regresa a donde estaba
    function alCancelar() { var p = pulsado; pulsado = null; clearTimeout(reloj); sinSenalar(); if (p) { mover(p.antes); } }
    function alSenalar(e) {
      if (pulsado && pulsado.suelto) { pulsado = null; }  // se pulsó la aguja sin moverla: el control no avisa y el globo no volvería
      if (pulsado && Math.abs(e.clientX - pulsado.x) > 3) { pulsado.movido = true; }
      var i = pulsado && pulsado.movido ? null : barraEn(e);
      Array.prototype.forEach.call(grafica.children, function (r) { r.classList.toggle('era-t-senalada', Number(r.dataset.barra) === i); });
      globo.hidden = i === null; if (i === null) { return; }
      var b = barras[i], de = sumarDias(datos.primer_dia, b.desde), a = sumarDias(datos.primer_dia, b.hasta);
      globo.textContent = plural(b.cambios, 'cambio', 'cambios') + (de === a ? ' el ' + largo(de) : ' del ' + tramo(de, a));
      var ancho = globo.getBoundingClientRect().width, tope = control.clientWidth - ancho;
      globo.style.left = Math.round(Math.max(0, Math.min(tope, b.x + MEDIO_AGARRE - ancho / 2))) + 'px';
    }
    function sinSenalar() { globo.hidden = true; Array.prototype.forEach.call(grafica.children, function (r) { r.classList.remove('era-t-senalada'); }); }

    /* La falla va en su propio renglón y ofrece repetir. La fecha y la aguja regresan a lo que enseña la página */
    function avisar(texto, repetirlo) {
      quitarAviso();
      cuerpo.prepend(nodo('p', { class: 'era-t-aviso', role: 'alert' }, [texto, nodo('button', { type: 'button', texto: 'Volver a intentar', onclick: function () { quitarAviso(); control.focus({ preventScroll: true }); repetirlo(); } })])); medir();
    }
    function quitarAviso() { var a = cuerpo.querySelector('.era-t-aviso'); if (a) { a.remove(); medir(); } }

    /* Pide un día o una comparación al sistema. Sólo cuenta el último pedido: una respuesta tardía no pisa a la buena */
    function pedir(v, op) {
      if (!abierta) { return Promise.resolve(false); }
      op = op || {}; var turno = ++pedido, antesHabiaFoco = document.activeElement !== document.body; clearTimeout(reloj); fallido = null; enCamino = true;
      var aviso = setTimeout(function () { if (turno === pedido) { elEstado.textContent = 'Leyendo…'; caja.setAttribute('aria-busy', 'true'); } }, 300);
      var modo = { arrastrando: !!op.arrastrando, reproduciendo: !!op.reproduciendo, unDia: !!v.unDia, vigente: function () { return turno === pedido; } };
      return Promise.resolve().then(function () {
        return v.modo === 'comparar' ? cfg.comparar(v.de, v.a, modo) : cfg.ver(v.modo === 'hoy' ? null : v.dia, modo);
      }).then(function () {
        clearTimeout(aviso); if (turno !== pedido) { return false; }
        caja.removeAttribute('aria-busy'); quitarAviso(); enCamino = false;
        visto = { modo: v.modo, dia: v.dia || null, de: v.de || null, a: v.a || null, unDia: !!v.unDia }; rotular(visto);
        if (!op.arrastrando && !op.sinDireccion) { escribirDireccion(); }
        if (v.modo === 'comparar' && document.activeElement === document.body) { var h = document.querySelector('.era-c-cab h2'); if (h && antesHabiaFoco) { h.focus({ preventScroll: true }); } }
        // Con el foco en la línea, el lector de pantalla ya dice la fecha; al reproducir no se anuncia cada día
        if (!op.arrastrando && !op.reproduciendo && document.activeElement !== control) { voz.textContent = v.modo === 'comparar' ? (v.unDia ? 'Qué cambió el ' + largo(v.a) : 'Comparación del ' + tramo(v.de, v.a)) : btDia.textContent + '. ' + (v.modo === 'hoy' ? '' : textoCambios(v.dia)); }
        return true;
      }, function (error) {
        clearTimeout(aviso); if (turno !== pedido) { return false; }
        caja.removeAttribute('aria-busy'); detener(); enCamino = false; fallido = v; rotular(visto); escribirDireccion();  // si se llegó aquí con «Atrás», la dirección ya decía otra cosa
        avisar((v.modo === 'comparar' ? 'No se pudo comparar del ' + tramo(v.de, v.a) : 'No se pudo leer el ' + largo(v.modo === 'hoy' ? datos.hoy : v.dia)) + '. ' + (error && error.message ? error.message : ''),
          function () { if (op.alCerrarse) { cerrar(); } else { pedir(v, { sinDireccion: op.sinDireccion }); } });
        return false;
      });
    }
    function mover(v, op) {
      rotular(v); if (v.modo === 'comparar') { regreso = punta(v); }
      if (!igual(v, visto) || fallido || enCamino) { return pedir(v, op); }
      clearTimeout(reloj); escribirDireccion(); return Promise.resolve(true);
    }
    function ir(dia, op) { return mover(aDonde(acotar(dia)), op); }
    function alArrastrar() {
      detener(); var v = aDonde(diaDelControl()); rotular(v); clearTimeout(reloj); ++pedido;  // lo que venía en camino ya no es lo que se busca
      reloj = setTimeout(function () { if (v.modo === 'comparar') { regreso = punta(v); } pedir(v, { arrastrando: true }); }, ESPERA_ARRASTRE);
    }
    function alSoltar() {
      clearTimeout(reloj); var p = pulsado; pulsado = null; sinSenalar();
      ir(p && !p.movido && p.barra !== null ? sumarDias(datos.primer_dia, barras[p.barra].ultimo) : diaDelControl());
    }
    // Con el teclado: flechas de día en día (del navegador); con Mayúsculas, de cambio en cambio
    function teclaDelControl(e) {
      pulsado = null; if (!e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) { return; }
      e.preventDefault(); detener(); irAlCambio(e.key === 'ArrowLeft' ? -1 : 1);
    }
    function vecino(dia, sentido, v) {
      var tope = v && v.modo === 'comparar' ? (v.unDia ? datos.hoy : sumarDias(v.a, -1)) : datos.hoy, piso = v && v.unDia ? sumarDias(datos.primer_dia, 1) : datos.primer_dia;
      var lista = conCambios.filter(function (d) { return d >= piso && d <= tope && (sentido < 0 ? d < dia : d > dia); });
      if (lista.length) { return sentido < 0 ? lista[lista.length - 1] : lista[0]; }
      return sentido > 0 && dia < tope && !(v && v.modo === 'comparar') ? tope : null;
    }
    function irAlCambio(sentido) { var d = vecino(diaDelControl(), sentido, rotulado); return d ? ir(d) : Promise.resolve(false); }

    /* La fecha se pulsa y se vuelve campo ahí mismo, con el calendario del navegador */
    function editarFecha(e) {
      detener(); editando = true; tecleo = false; fecha.min = datos.primer_dia; fecha.max = datos.hoy; fecha.value = punta(rotulado);
      btDia.hidden = true; fecha.hidden = false; fecha.focus({ preventScroll: true });
      if (e && e.detail) { try { fecha.showPicker(); } catch (error) { /* sin calendario del navegador, el campo queda para escribir */ } }  // con el teclado se escribe: abierto, el calendario se queda con las teclas
    }
    function aplicarFecha(conFoco) {
      if (!editando) { return; }
      var d = fecha.value; editando = false; fecha.hidden = true; btDia.hidden = false;
      if (conFoco) { btDia.focus({ preventScroll: true }); }
      if (esDia(d) && d !== punta(rotulado)) { ir(d); }
    }
    function teclaDeLaFecha(e) {
      if (e.key === 'Enter') { e.preventDefault(); aplicarFecha(true); return; }
      if (e.key === 'Escape') { e.preventDefault(); fecha.value = ''; aplicarFecha(true); return; }
      tecleo = tecleo || e.key !== 'Tab';  // al escribir, cada cifra ya es una fecha válida: se espera a Entrar o a salir del campo
    }

    /* Reproducir: de cambio en cambio hasta hoy. La pausa se reparte entre los pasos para que nunca aburra ni se atropelle */
    function reproducir() {
      if (rotulado.modo === 'comparar') { return; }
      reproduciendo = true; pintarReproducir();
      var arranque = diaDelControl() >= datos.hoy ? (conCambios.length ? conCambios[0] : datos.primer_dia) : null, desde = arranque || diaDelControl();
      var pausa = Math.min(900, Math.max(400, Math.round(30000 / Math.max(1, conCambios.filter(function (d) { return d > desde; }).length))));
      (arranque ? ir(arranque, { reproduciendo: true }) : Promise.resolve(true)).then(function paso(bien) {
        if (!reproduciendo || !bien) { return; }
        reloj = setTimeout(function () {
          if (!reproduciendo) { return; }
          var d = vecino(diaDelControl(), 1); if (!d) { detener(); return; }
          ir(d, { reproduciendo: true }).then(function (b) { if (b && d >= datos.hoy) { detener(); return; } paso(b); });
        }, pausa);
      });
    }
    function detener() {
      if (!reproduciendo) { return; }
      reproduciendo = false; clearTimeout(reloj); pintarReproducir(); voz.textContent = btDia.textContent + '. ' + (visto.modo === 'pasado' ? textoCambios(visto.dia) : '');
    }

    /* Comparar */
    function comparar(de, a, op) {
      if (!abierta) { return cfg.comparar ? abrir().then(function () { return comparar(de, a, op); }) : Promise.resolve(false); }
      op = op || {}; de = acotar(de); a = acotar(a);
      if (!cfg.comparar || de >= a) { return Promise.resolve(false); }
      if (rotulado.modo !== 'comparar') { regreso = op.sinDireccion ? null : punta(rotulado); }  // con un enlace no hay de dónde se venía: se regresa al día que dice la cinta
      var v = { modo: 'comparar', de: de, a: a, unDia: !!op.unDia };
      rotular(v); return pedir(v, op);
    }
    function compararDesdeAqui() {
      if (rotulado.modo === 'pasado') { return comparar(rotulado.dia, datos.hoy); }
      return comparar(mesAnterior(datos.hoy), datos.hoy);  // en hoy: el mismo día del mes anterior, o el primero si no hay tanta historia
    }
    function verCambiosDelDia() {
      var dia = punta(rotulado); detener();
      btComparar.focus({ preventScroll: true });  // el texto que se pulsó deja de ser botón: sin esto el foco se perdería
      return comparar(sumarDias(dia, -1), dia, { unDia: true });
    }
    function dejarDeComparar() {
      if (rotulado.modo !== 'comparar') { return Promise.resolve(true); }
      var v = verDia(regreso || punta(rotulado)); rotular(v); return pedir(v);
    }

    /* La dirección: entrar al pasado agrega una sola entrada y moverse la reemplaza. «Atrás» regresa a hoy */
    function leerDireccion() {
      var q = new URLSearchParams(location.search), dia = q.get('dia'), hasta = q.get('hasta');
      return esDia(dia) ? { dia: dia, hasta: esDia(hasta) && hasta > dia ? hasta : null } : null;
    }
    function escribirDireccion() {
      if (cfg.direccion === false) { return; }
      var u = new URL(location.href), antes = u.searchParams.has('dia');
      if (visto.modo === 'hoy') { u.searchParams.delete('dia'); u.searchParams.delete('hasta'); }
      else {
        u.searchParams.set('dia', visto.modo === 'comparar' ? visto.de : visto.dia);
        if (visto.modo === 'comparar') { u.searchParams.set('hasta', visto.a); } else { u.searchParams.delete('hasta'); }
      }
      if (u.href === location.href) { return; }
      try { if (!antes && visto.modo !== 'hoy') { history.pushState(history.state, '', u); } else { history.replaceState(history.state, '', u); } } catch (error) { /* abierta desde el disco no hay dirección que escribir */ }
    }
    function seguirDireccion() {
      var d = leerDireccion();
      if (!d) { return abierta ? cerrar({ sinDireccion: true }) : Promise.resolve(true); }
      return (abierta ? Promise.resolve(true) : abrir(null, true)).then(function (bien) {
        if (!bien) { return false; }
        if (d.hasta && cfg.comparar) { return comparar(d.dia, d.hasta, { unDia: sumarDias(d.dia, 1) === d.hasta && d.hasta < datos.hoy, sinDireccion: true }); }
        var v = verDia(acotar(d.dia)); return igual(v, visto) && !enCamino ? true : (rotular(v), pedir(v, { sinDireccion: true }));
      });
    }
    if (cfg.direccion !== false) { window.addEventListener('popstate', function () { detener(); seguirDireccion(); }); }

    function releer() {
      return cfg.leerDias().then(function (d) {
        datos = d; conCambios = d.dias.filter(function (x) { return x.cambios > 0; }).map(function (x) { return x.dia; }).sort();
        control.max = indice(d.hoy);
        var unSoloDia = d.primer_dia === d.hoy;
        linea.hidden = unSoloDia; nota.hidden = !unSoloDia; btComparar.hidden = unSoloDia || !cfg.comparar; btDia.disabled = unSoloDia;
        if (abierta) { pintarBarras(); }
      });
    }
    function abrir(dia, sinFoco) {
      if (abierta) { return dia ? ir(dia) : Promise.resolve(true); }
      if (abriendo) { return abriendo.then(function (bien) { return abierta && dia ? ir(dia) : bien; }); }  // un doble clic no la abre dos veces
      ultimoFoco = document.activeElement;
      var fin = function () { abriendo = null; };
      abriendo = releer().then(function () {
        clearTimeout(relojCierre); caja.classList.remove('era-t-cerrando'); caja.inert = false;
        abierta = true; caja.hidden = false; document.documentElement.classList.add('era-t-abierta'); if (cfg.boton) { cfg.boton.hidden = true; }
        visto = { modo: 'hoy', dia: null, de: null, a: null, unDia: false }; regreso = null; enCamino = false;
        pintarReproducir(); rotular(visto); pintarBarras();
        if (typeof ResizeObserver === 'function') { observador = new ResizeObserver(pintarBarras); observador.observe(caja); }
        if (!sinFoco) { (linea.hidden ? btHoy : control).focus({ preventScroll: true }); }  // con un enlace nadie pidió la cinta: el foco se queda al inicio de la página
        if (cfg.alAbrir) { cfg.alAbrir(); }
        return dia ? ir(dia) : true;
      });
      abriendo.then(fin, fin);
      return abriendo;
    }
    function cerrar(op) {
      if (!abierta) { return Promise.resolve(true); }
      detener(); clearTimeout(reloj);
      var listo = visto.modo === 'hoy' && !enCamino ? Promise.resolve(true) : pedir({ modo: 'hoy' }, { sinDireccion: op && op.sinDireccion, alCerrarse: true });
      return listo.then(function (bien) {
        if (!bien) { return false; }  // sin haber leído hoy, la página sigue en el pasado: la cinta no se quita
        quitarAviso(); fallido = null;  // al volver a abrirla, la falla de antes ya no viene al caso
        abierta = false; document.documentElement.classList.remove('era-t-abierta'); if (cfg.boton) { cfg.boton.hidden = false; }
        if (observador) { observador.disconnect(); observador = null; }
        var conFoco = caja.contains(document.activeElement) || document.activeElement === document.body, destino = ultimoFoco && ultimoFoco.isConnected && ultimoFoco !== document.body ? ultimoFoco : cfg.boton;
        if (conFoco && destino && destino.focus) { destino.focus({ preventScroll: true }); }
        if (reducido()) { caja.hidden = true; } else { caja.inert = true; caja.classList.add('era-t-cerrando'); relojCierre = setTimeout(function () { caja.hidden = true; caja.inert = false; caja.classList.remove('era-t-cerrando'); }, 200); }
        if (cfg.alCerrar) { cfg.alCerrar(); }
        return true;
      });
    }
    return {
      arrancar: seguirDireccion, abrir: abrir, cerrar: cerrar, releer: releer, dejarDeComparar: dejarDeComparar, comparar: comparar,
      ir: function (d) { detener(); return abierta ? (rotulado.modo === 'comparar' ? mover(verDia(acotar(d))) : ir(d)) : abrir(d); },
      repetir: function () { return abierta && visto.modo !== 'hoy' ? pedir(visto) : Promise.resolve(true); },  // la misma fecha en otra pantalla o con otros filtros
      dia: function () { return abierta && visto.modo === 'pasado' ? visto.dia : null; },
      diaDeFicha: function () { return !abierta || visto.modo === 'hoy' ? null : visto.modo === 'pasado' ? visto.dia : visto.a < datos.hoy ? visto.a : null; },  // desde una comparación, la ficha se lee en la segunda fecha
      // «Ver ese día» en una ficha: entrega el día en que hay que leerla, o falso si no se pudo. Desde una comparación sólo cambia la ficha: la comparación se queda atrás como estaba
      fichaEn: function (d) {
        function suyo() { var x = acotar(d); return x < datos.hoy ? x : null; }  // con la cinta sin abrir todavía no se sabe cuál es el primer día
        if (abierta && visto.modo === 'comparar') { return Promise.resolve(suyo()); }
        detener(); return (abierta ? ir(d) : abrir(d)).then(function (bien) { return bien ? suyo() : false; });
      },
      hasta: function () { return visto.modo === 'comparar' ? { de: visto.de, a: visto.a } : null; },
      modo: function () { return abierta ? visto.modo : 'hoy'; },
      enPasado: function () { return abierta && visto.modo !== 'hoy'; },
      datos: function () { return datos; }
    };
  }

  /* ---------- La comparación: cuánto, por qué y quién ---------- */
  var CLASES = [['entra', 'Entró', 1], ['sale', 'Salió', -1], ['sube', 'Subió', 1], ['baja', 'Bajó', -1]];
  var NOMBRE_CLASE = { entra: 'Entró', sale: 'Salió', sube: 'Subió', baja: 'Bajó' };
  function formatoDe(m) {
    return function (x) {
      if (m.formato) { return m.formato(Math.abs(x)); }
      var d = m.decimales || 0; if (x && Math.abs(x) < 0.5 * Math.pow(10, -d)) { d = 2; }  // un importe chico no se lee como cero
      return Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d });
    };
  }
  // Un cambio que no alcanza a verse con el redondeo de la cifra no se escribe «0 más», pero tampoco se calla
  function noSeVe(x, f) { return x !== 0 && !/[1-9]/.test(f(x)); }
  function conSigno(x, f) { return x === 0 ? '0' : noSeVe(x, f) ? 'casi 0' : (x > 0 ? '+' : '\u2212') + f(x); }
  function masOMenos(x, f) { return x === 0 ? 'Igual' : noSeVe(x, f) ? 'Casi igual' : f(x) + (x > 0 ? ' más' : ' menos'); }
  // La diferencia que se lee sale de las dos cifras que se ven: 778 y 954 dan 176, aunque con sus decimales dé 175.4
  function diferenciaVista(c, m) {
    var d = limpio(c.final - c.inicial); if (c.conteo || m.formato) { return d; }
    var k = Math.pow(10, m.decimales || 0), r = function (x) { return Math.sign(x) * Math.round(Math.abs(x) * k); }, v = limpio((r(c.final) - r(c.inicial)) / k);
    return v || (Math.abs(d) * k < 0.5 ? d : Math.sign(d) * 1e-5);  // dos cifras que se leen iguales no dicen «1 más»
  }
  function textoValor(x, campo) {
    if (vacio(x)) { return 'sin dato'; }
    if (campo && campo.formato) { return campo.formato(x); }
    return typeof x === 'number' ? x.toLocaleString('es-MX', { maximumFractionDigits: 2 }) : typeof x === 'boolean' ? (x ? 'sí' : 'no') : esDia(x) ? largo(x) : String(x);
  }
  function deA(nombre, antes, despues, campo) {
    var x = textoValor(antes, campo), y = textoValor(despues, campo);
    if (x === y && typeof antes === 'number' && typeof despues === 'number') { x = antes.toLocaleString('es-MX', { maximumFractionDigits: 6 }); y = despues.toLocaleString('es-MX', { maximumFractionDigits: 6 }); }  // el redondeo escondía el cambio
    return nombre + ': de ' + x + ' a ' + y;
  }
  function diaDePaso(p) { return p.dia || diaMexico(p.cuando_utc); }
  function momento(p) { return largo(diaDePaso(p)) + (p.cuando_utc ? ', ' + horaMexico(p.cuando_utc) : ''); }
  function textoPaso(p, creado) {
    var c = (p.campos || []).map(function (x) { return deA(x.nombre || x.campo, x.antes, x.despues); });
    return c.length ? c.join('. ') : creado || p.actividad_nombre || 'Sin cambio en sus datos';
  }

  /*
   * comparacion({ de, a, hoy, primer_dia, unDia, partes, clave, registro, filtros, alQuitarFiltros, alCambiarFechas, alElegir }) → elemento
   *   partes: una por tipo de registro, [{ antes, despues, pasos, cfg }]. cfg es el de comparar() y además lleva:
   *     sustantivo: { uno, varios, genero: 'f' o 'm', nuevo, quitado }      («oportunidad», «oportunidades», 'f', «Oportunidad nueva», «Se eliminó»)
   *     abrir(cambio): abre la ficha de ese registro (opcional)
   *     sinEditar: por qué cambia un registro que nadie editó, si en ese sistema no es la fecha ni un catálogo: texto o función del cambio (opcional; pide version())
   *     causa: qué mueve una cifra o un dato sin que nadie edite el registro, para siNadieLoEdita. Un texto («la fecha») o causa(cambio, medida) → texto
   *     campos[].formato(valor) y medidas[].formato(valor) o medidas[].decimales (opcionales)
   *   registro: la llave del registro de donde se regresa (opcional). La lista se abre hasta donde haga falta para que se vea; el foco lo pone el sistema.
   *   filtros: verdadero si la pantalla tiene filtros puestos; cada parte los lleva en cfg.filtro.
   */
  function comparacion(cfg) {
    var medidas = [], partes = cfg.partes.map(function (p) {
      var r = comparar(p.antes, p.despues, p.cfg), parte = { cfg: p.cfg, s: p.cfg.sustantivo, cambios: unirPasos(r.cambios, p.pasos) };
      r.cuadre.forEach(function (c, i) { medidas.push({ c: c, m: p.cfg.medidas[i], parte: parte, f: formatoDe(p.cfg.medidas[i]) }); });
      return parte;
    });
    var elegida = medidas.find(function (x) { return x.c.clave === cfg.clave; }) || medidas[0], filtro = null, conResto = false, enteras = false, conTabla = false;
    var f = function (s, m, h) { return s.genero === 'm' ? m : h; };  // concordancia: masculino o femenino
    var fin = cfg.a === cfg.hoy ? 'Hoy, ' + largo(cfg.a) : largo(cfg.a);
    var voz = nodo('p', { class: 'era-t-voz', role: 'status' });

    /* Encabezado */
    var titulo = cfg.unDia ? 'Qué cambió el ' + largo(cfg.a) : 'Del ' + largo(cfg.de) + (cfg.a === cfg.hoy ? ' a hoy' : ' al ' + largo(cfg.a));
    var resumen = nodo('p');
    partes.forEach(function (p) {
      var n = p.cambios.length;
      if (!n) { resumen.append('No cambió ' + f(p.s, 'ningún ', 'ninguna ') + p.s.uno + '. '); return; }
      resumen.append(enlace(plural(n, p.s.uno + ' cambió', p.s.varios + ' cambiaron'), function () {
        if (elegida.parte !== p) { elegida = medidas.find(function (x) { return x.parte === p; }); }
        filtro = null; conResto = 'todas'; enteras = true; elegir('todas');
      }), '. ');
    });
    resumen.append('Pulsa una cifra para ver su cuenta.');
    var lado = nodo('div', { class: 'era-c-lado' });
    function botonFechas() { return nodo('button', { type: 'button', class: 'era-c-boton', texto: 'Cambiar fechas', onclick: abrirFechas }); }
    function abrirFechas() {
      var campo = function (texto, valor) { var i = nodo('input', { type: 'date', value: valor, min: cfg.primer_dia, max: cfg.hoy, required: true }); return { i: i, l: nodo('label', {}, [texto, i]) }; };
      var x = campo('Primera fecha', cfg.de), y = campo('Segunda fecha', cfg.a), aviso = nodo('p', { class: 'era-c-aviso', role: 'alert' });
      function volver() { lado.replaceChildren(botonFechas()); lado.firstChild.focus(); }
      lado.replaceChildren(nodo('form', { class: 'era-c-fechas', novalidate: true, onkeydown: function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); volver(); } },
        onsubmit: function (e) {
          e.preventDefault(); aviso.textContent = !esDia(x.i.value) || !esDia(y.i.value) ? 'Escribe las dos fechas.' : x.i.value >= y.i.value ? 'La segunda fecha debe ser posterior a la primera.'
            : x.i.value < cfg.primer_dia ? 'La historia empieza el ' + largo(cfg.primer_dia) + '.' : y.i.value > cfg.hoy ? 'La segunda fecha no puede ser posterior a hoy.' : '';
          if (aviso.textContent) { (x.i.value < cfg.primer_dia || !esDia(x.i.value) ? x.i : y.i).focus(); return; }
          cfg.alCambiarFechas(x.i.value, y.i.value);
        } }, [x.l, y.l, nodo('button', { type: 'submit', class: 'era-c-boton era-c-fuerte', texto: 'Comparar' }), nodo('button', { type: 'button', class: 'era-c-boton', texto: 'Cancelar', onclick: volver }), aviso]));
      x.i.focus();
    }
    if (cfg.alCambiarFechas) { lado.append(botonFechas()); }
    var cab = nodo('div', { class: 'era-c-cab' }, [nodo('div', {}, [nodo('h2', { texto: titulo, tabindex: '-1' }), resumen,
      cfg.filtros ? nodo('p', {}, ['Con los filtros de la pantalla. ', cfg.alQuitarFiltros ? enlace('Quitar filtros', cfg.alQuitarFiltros) : null]) : null]), lado]);

    // La unidad va junto a su cifra, igual que en el tablero
    function unidad(c) { return c.unidad ? nodo('span', { class: 'era-c-unidad', texto: c.unidad }) : null; }

    /* Franja de cifras: la marca de la elegida es una sola línea que viaja */
    var marca = nodo('span', { class: 'era-c-marca', 'aria-hidden': 'true' });
    var botones = medidas.map(function (x) {
      return nodo('button', { type: 'button', class: 'era-c-cifra', 'data-clave': x.c.clave, onclick: function () { if (elegida === x && !filtro) { return; } elegida = x; filtro = null; conResto = false; enteras = false; elegir(); } }, [
        nodo('span', { class: 'era-c-nombre', texto: x.c.nombre }), nodo('span', { class: 'era-c-valor', texto: (x.c.final < 0 ? '\u2212' : '') + x.f(x.c.final) }), unidad(x.c),
        nodo('span', { class: 'era-c-antes' }, ['Antes ' + (x.c.inicial < 0 ? '\u2212' : '') + x.f(x.c.inicial) + '. ', nodo('b', { texto: masOMenos(diferenciaVista(x.c, x.m), x.f) })])]);
    });
    // Las columnas las decide la hoja: todas en un renglón o, si no caben, la mitad y la mitad
    var cuantas = medidas.length, franja = nodo('div', { class: 'era-c-cifras' + (cuantas > 4 ? ' era-c-compacta' : ''), role: 'group', 'aria-label': 'Cifras que se comparan' }, botones.concat([marca]));
    franja.style.setProperty('--era-c-n', cuantas); franja.style.setProperty('--era-c-mitad', cuantas > 3 ? Math.ceil(cuantas / 2) : cuantas);
    function colocarMarca(sinViaje) {
      var b = botones[medidas.indexOf(elegida)]; if (!b || !b.offsetWidth) { return; }
      var lateral = getComputedStyle(franja).getPropertyValue('--era-c-lateral').trim() === '1';
      if (sinViaje) { marca.classList.add('era-c-quieta'); }
      marca.style.width = lateral ? '3px' : (b.offsetWidth - 40) + 'px'; marca.style.height = lateral ? (b.offsetHeight - 24) + 'px' : '3px';
      marca.style.transform = lateral ? 'translate(0px, ' + (b.offsetTop + 12) + 'px)' : 'translate(' + (b.offsetLeft + 20) + 'px, ' + (b.offsetTop + b.offsetHeight - 3) + 'px)';
      if (sinViaje) { void marca.offsetWidth; marca.classList.remove('era-c-quieta'); }
    }

    /* La cuenta: una suma con una barra en cada movimiento, a los dos lados del cero */
    var explica = nodo('div', { class: 'era-c-explica' });
    function cuenta() {
      var c = elegida.c, fm = elegida.f, s = elegida.parte.s, d = diferenciaVista(c, elegida.m), tope = Math.max(c.entra, c.sale, c.sube, c.baja);
      var suma = nodo('div', { class: 'era-c-suma era-grafica' }, [nodo('div', { class: 'era-c-ren era-c-extremo' }, [nodo('b', { texto: largo(cfg.de) }), nodo('span', { class: 'era-c-n', texto: (c.inicial < 0 ? '\u2212' : '') + fm(c.inicial) })])]);
      CLASES.forEach(function (z) {
        if (elegida.m.conteo && (z[0] === 'sube' || z[0] === 'baja')) { return; }
        var monto = c[z[0]], n = elegida.parte.cambios.filter(function (x) { return x.efecto[c.clave] && x.efecto[c.clave].clase === z[0]; }).length;
        var cuantos = n ? plural(n, s.uno, s.varios) : f(s, 'Ninguno', 'Ninguna'), barra = null;
        if (monto) { barra = nodo('span', { class: 'era-c-barra era-marca era-marca--fila ' + (z[2] * monto > 0 ? 'era-c-mas' : 'era-c-menos') }); barra.style.width = (Math.abs(monto) / tope * 50) + '%'; }
        suma.append(nodo(n ? 'button' : 'div', n ? { type: 'button', class: 'era-c-ren', 'data-clase': z[0], 'aria-pressed': String(filtro === z[0]), 'aria-label': z[1] + ', ' + cuantos + ', ' + (z[2] * monto < 0 ? 'menos ' : 'más ') + fm(monto),
          onclick: function () { filtro = filtro === z[0] ? null : z[0]; conResto = false; enteras = false; elegir(z[0]); } } : { class: 'era-c-ren era-c-cero' },
          [nodo('span', {}, [nodo('b', { texto: z[1] }), nodo('small', { texto: cuantos })]), nodo('span', { class: 'era-c-eje', 'aria-hidden': 'true' }, [barra]), nodo('span', { class: 'era-c-n', texto: conSigno(z[2] * monto, fm) })]));
      });
      suma.append(nodo('div', { class: 'era-c-raya' }), nodo('div', { class: 'era-c-ren era-c-extremo era-c-final' }, [nodo('b', { texto: fin }), nodo('span', { class: 'era-c-n', texto: (c.final < 0 ? '\u2212' : '') + fm(c.final) })]));
      var pie = nodo('p', { class: 'era-c-cuadra' }), tablaEn = nodo('div');
      if (c.cuadra) { pie.append('La suma cuadra con el tablero. '); }
      else if (!c.cuadraInicio) { pie.append(nodo('span', { class: 'era-c-aviso', texto: 'No cuadra al inicio: el tablero del ' + largo(cfg.de) + ' dice ' + fm(limpio(c.inicial - c.diferenciaInicial)) + '. Diferencia de ' + fm(c.diferenciaInicial) + '. ' })); }
      else { pie.append(nodo('span', { class: 'era-c-aviso', texto: 'No cuadra: el tablero dice ' + fm(limpio(c.final - c.diferencia)) + '. Diferencia de ' + fm(c.diferencia) + '. ' })); }
      if (!c.conteo && redondeoVisible(c, elegida.m)) { pie.append('Los renglones se redondean y pueden diferir de la suma por 1. '); }
      var bt = enlace(conTabla ? 'Ocultar la tabla del cuadre' : 'Ver la tabla del cuadre', function () { conTabla = !conTabla; bt.textContent = conTabla ? 'Ocultar la tabla del cuadre' : 'Ver la tabla del cuadre'; bt.setAttribute('aria-expanded', String(conTabla)); tablaEn.replaceChildren(conTabla ? tabla() : ''); }, { 'aria-expanded': String(conTabla) });
      pie.append(bt); if (conTabla) { tablaEn.append(tabla()); }
      return nodo('div', { class: 'era-c-cuenta' }, [nodo('div', { class: 'era-c-titulo' }, [nodo('h3', { texto: c.nombre + ': ' + (d === 0 || noSeVe(d, fm) ? masOMenos(d, fm).toLowerCase() : masOMenos(d, fm)) }), unidad(c)]), suma, pie, tablaEn]);
    }
    // Con los importes redondeados a la vista, ¿la suma de los renglones deja de dar el final?
    function redondeoVisible(c, m) {
      if (m.formato) { return false; }
      var k = Math.pow(10, m.decimales || 0), r = function (x) { return Math.round(x * k); };
      return r(c.inicial) + r(c.entra) - r(c.sale) + r(c.sube) - r(c.baja) !== r(c.final);
    }
    // La comprobación completa, con centavos: las mismas ocho columnas para todas las cifras
    function tabla() {
      var n2 = function (x, c) { return (x < 0 ? '\u2212' : '') + Math.abs(x).toLocaleString('es-MX', { maximumFractionDigits: c.tolerancia < 0.01 ? 5 : 2 }); };
      var filas = medidas.map(function (x) { var c = x.c; return nodo('tr', {}, [nodo('th', { scope: 'row', texto: c.nombre })].concat([c.inicial, c.entra, c.sale, c.sube, c.baja, c.final, c.cuadraInicio ? c.diferencia : c.diferenciaInicial].map(function (v) { return nodo('td', { texto: n2(v, c) }); }))); });
      return nodo('div', { class: 'era-c-tabla', tabindex: '0', role: 'region', 'aria-label': 'Tabla del cuadre' }, [nodo('table', {}, [nodo('thead', {}, [nodo('tr', {}, ['Cifra', 'Inicial', 'Entró', 'Salió', 'Subió', 'Bajó', 'Final', 'Diferencia'].map(function (t) { return nodo('th', { scope: 'col', texto: t }); }))]), nodo('tbody', {}, filas)])]);
    }

    /* Quién la movió */
    function quienYCuando(c) {
      var n = c.pasos.length, u = n ? c.pasos[n - 1] : null, p = nodo('p', { class: 'era-c-paso' });
      var x = elegida.parte.cfg.sinEditar;
      if (!u) { p.textContent = c.clase === 'cambio' && c.editado === false ? (typeof x === 'function' ? x(c) : x) || 'Nadie lo editó: cambió por la fecha o por un catálogo' : c.clase === 'cambio' && c.editado === null ? 'Sin edición registrada' : 'Sin registro de quién'; return [p]; }
      var texto = (u.quien || 'Sin registro de quién') + ', ' + largo(diaDePaso(u));
      if (n === 1) { p.textContent = texto; return [p]; }
      var detalle = nodo('ol', { class: 'era-c-pasos', hidden: true }), bt = nodo('button', { type: 'button', class: 'era-c-despliega', 'aria-expanded': 'false', texto: plural(n, 'paso', 'pasos') + '. El último: ' + texto, onclick: function () {
        var abrirlo = detalle.hidden; if (!detalle.childNodes.length) { c.pasos.slice().reverse().forEach(function (x) { detalle.append(nodo('li', {}, [nodo('b', { texto: momento(x) }), ' ', textoPaso(x) + '. ' + (x.quien || 'Sin registro de quién')])); }); }
        detalle.hidden = !abrirlo; bt.setAttribute('aria-expanded', String(abrirlo));
      } });
      p.append(bt); return [p, detalle];
    }
    function porOtraCausa(c) { var x = elegida.parte.cfg.causa; return (typeof x === 'function' ? x(c, elegida.c.clave) : x) || 'la fecha o un catálogo'; }
    function renglon(c, conEfecto) {
      var parte = elegida.parte, e = c.efecto[elegida.c.clave], que = nodo('p', { class: 'era-c-que' }), textos = [que].concat(quienYCuando(c));
      var enTexto = function (x) { return deA(x.nombre, x.antes, x.despues, (parte.cfg.campos || []).find(function (y) { return y.clave === x.campo; })); };
      var laCifra = function () { return elegida.c.nombre + ': de ' + (e.antes === null ? 'no contar' : elegida.f(e.antes)) + ' a ' + (e.despues === null ? 'no contar' : elegida.f(e.despues)); };
      // Los primeros datos y, si son muchos, el resto a un clic
      function datosEn(p, inicio, campos) {
        var t = campos.map(enTexto); p.textContent = inicio + t.slice(0, t.length > 4 ? 3 : 4).join('. ');
        if (t.length > 4) { p.append('. ', enlace('Ver los ' + t.length + ' datos que cambiaron', function () { p.textContent = inicio + t.join('. '); })); }
      }
      // Alguien lo editó, pero otra cosa bastaba para mover la cifra o alguno de sus datos: se dice cuál, y las ediciones van aparte, junto a su persona.
      // No se niega la edición: a veces cada una bastaba por separado (se cerró, y además su cuenta dejó de cumplir el filtro)
      var ajenos = c.editado === false ? [] : c.campos.filter(function (x) { return x.sinEdicion; }), aparte = c.editado === false || !e ? null : e.sinEdicion;
      if (c.clase === 'nuevo') { que.textContent = parte.s.nuevo; } else if (c.clase === 'quitado') { que.textContent = parte.s.quitado; }
      else if (aparte || ajenos.length) {
        var propios = c.campos.filter(function (x) { return !x.sinEdicion; }), otra = nodo('p', { class: 'era-c-que' }), basto = 'Bastó ' + porOtraCausa(c) + ': habría cambiado igual aunque nadie ' + f(parte.s, 'lo', 'la') + ' editara.';
        // La cifra la movió la edición: ésa se lee primero, con su persona, y al final el dato que cambió por otra cosa
        if (!aparte && propios.length) { datosEn(que, '', propios); otra.textContent = (ajenos.length > 1 ? 'Además cambiaron otros datos, por ' : 'Además cambió otro dato, por ') + porOtraCausa(c) + '. ' + ajenos.map(enTexto).join('. '); textos.push(otra); }
        else {
          que.textContent = (aparte ? [laCifra()] : []).concat(ajenos.filter(function (x) { return !aparte || x.nombre !== elegida.c.nombre; }).map(enTexto), aparte === 'parte' ? 'Una parte cambió por ' + porOtraCausa(c) + '; el resto, por una edición.' : basto).join('. ');
          if (propios.length) { datosEn(otra, 'Además se editó. ', propios); } else { otra.textContent = 'Además hubo pasos.'; }
          textos.splice(1, 0, otra);
        }
      } else if (!c.campos.length && e) { que.textContent = laCifra(); } else { datosEn(que, '', c.campos); }
      return nodo('li', { 'data-llave': c.llave }, [nodo('div', {}, [parte.cfg.abrir ? enlace(c.nombre, function (ev) { parte.cfg.abrir(c, ev.currentTarget); }) : nodo('b', { class: 'era-c-sinliga', texto: c.nombre })].concat(textos)),
        conEfecto ? nodo('div', { class: 'era-c-efecto' }, [conSigno(e.delta, elegida.f), nodo('small', { texto: NOMBRE_CLASE[e.clase] })]) : null]);
    }
    function lista(cambios, conEfecto) {
      var s = elegida.parte.s, ul = nodo('ul', { class: 'era-c-lista' }), corte = enteras || cambios.length <= 24 ? cambios.length : 20;
      ul.append.apply(ul, cambios.slice(0, corte).map(function (c) { return renglon(c, conEfecto); }));
      if (corte === cambios.length) { return [ul]; }
      var p = nodo('p', { class: 'era-c-pie' }, [enlace(f(s, 'Ver los ', 'Ver las ') + cambios.length.toLocaleString('es-MX'), function () {
        ul.append.apply(ul, cambios.slice(corte).map(function (c) { return renglon(c, conEfecto); })); p.remove(); var b = ul.children[corte].querySelector('button'); if (b) { b.focus(); }
      })]);
      return [ul, p];
    }
    function quien() {
      var k = elegida.c.clave, s = elegida.parte.s, todos = elegida.parte.cambios;
      var movieron = todos.filter(function (x) { return x.efecto[k] && (!filtro || x.efecto[k].clase === filtro); }).sort(function (x, y) { return Math.abs(y.efecto[k].delta) - Math.abs(x.efecto[k].delta); });
      var resto = todos.filter(function (x) { return !x.efecto[k]; });
      var e = nodo('div', { class: 'era-c-quien' }, [nodo('h3', { tabindex: '-1', texto: filtro ? NOMBRE_CLASE[filtro] + ': ' + plural(movieron.length, s.uno, s.varios) : conResto !== 'todas' ? 'Qué movió la cifra, de más a menos' : todos.length === 1 ? f(s, 'El ', 'La ') + s.uno + ' que cambió' : f(s, 'Los ', 'Las ') + plural(todos.length, s.uno, s.varios) + ' que cambiaron' })]);
      if (movieron.length) { e.append.apply(e, lista(movieron, true)); } else { e.append(nodo('p', { class: 'era-c-que', texto: 'Ningún cambio movió esta cifra.' })); }
      if (resto.length && !filtro) {
        if (conResto) { e.append(nodo('h3', { class: 'era-c-otros', tabindex: '-1', texto: 'Cambiaron sin mover esta cifra' })); e.append.apply(e, lista(resto, false)); }
        else {
          e.append(nodo('p', { class: 'era-c-pie' }, [enlace(resto.length === 1 ? f(s, 'Ver el que cambió sin mover esta cifra', 'Ver la que cambió sin mover esta cifra') : f(s, 'Ver los ', 'Ver las ') + resto.length.toLocaleString('es-MX') + ' que cambiaron sin mover esta cifra', function () { conResto = true; elegir('resto'); })]));
        }
      }
      return e;
    }
    function pintar() {
      botones.forEach(function (b, i) { b.setAttribute('aria-pressed', String(medidas[i] === elegida)); });
      explica.replaceChildren(cuenta(), quien());
    }
    // Al terminar se queda sólo el alto que hace falta para que la página no se mueva. No se mide dentro del fundido: ahí el navegador todavía entrega las medidas viejas
    var vuelta = 0;
    function soltarAlto() { var hoja = document.scrollingElement, alto = hoja.scrollTop; explica.style.minHeight = ''; var falta = alto + hoja.clientHeight - hoja.scrollHeight; if (falta > 0) { explica.style.minHeight = Math.ceil(explica.offsetHeight + falta) + 'px'; } hoja.scrollTop = alto; }
    // Lo que se pulsa enseña su resultado: si quedó más abajo de lo visible (en el teléfono), la página se desplaza lo justo
    function mostrar(h) { var cinta = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--era-t-alto')) || 0; if (h && h.getBoundingClientRect().top + 200 > window.innerHeight - cinta) { h.scrollIntoView({ block: 'nearest' }); } }
    // foco: lo que se pulsó se vuelve a dibujar; el foco regresa a su renglón
    function elegir(foco) {
      var turno = ++vuelta; colocarMarca(); explica.style.minHeight = explica.offsetHeight + 'px';  // una lista más corta encogería la página y movería lo que se acaba de pulsar
      return fundir(function () {
        pintar();
        var quienes = explica.querySelector('.era-c-quien h3'), b = foco === 'resto' ? explica.querySelector('.era-c-otros') : foco === 'todas' ? quienes : foco ? explica.querySelector('[data-clase="' + foco + '"]') : null; if (b) { b.focus({ preventScroll: true }); }
        mostrar(foco === 'resto' ? b : filtro || foco === 'todas' ? quienes : foco ? null : explica.querySelector('.era-c-cuenta h3'));
        voz.textContent = explica.querySelector('.era-c-cuenta h3').textContent + '. ' + explica.querySelector('.era-c-quien h3').textContent;
        if (cfg.alElegir) { cfg.alElegir(elegida.c.clave, filtro); }
      }, explica).then(function () { if (turno === vuelta) { soltarAlto(); } });
    }
    var caja = nodo('section', { class: 'era-c', 'aria-label': titulo }, [cab, franja, explica, voz]);
    var suyo = cfg.registro === undefined || cfg.registro === null ? null : String(cfg.registro), del = function (q) { return q.cambios.find(function (x) { return x.llave === suyo; }); };
    if (suyo !== null) {
      if (!del(elegida.parte)) { elegida = medidas.find(function (x) { return del(x.parte); }) || elegida; }
      conResto = !!del(elegida.parte) && !del(elegida.parte).efecto[elegida.c.clave];
    }
    pintar();
    if (suyo !== null && del(elegida.parte) && !explica.querySelector('[data-llave="' + CSS.escape(suyo) + '"]')) { enteras = true; pintar(); }
    if (typeof ResizeObserver === 'function') { new ResizeObserver(function () { colocarMarca(true); }).observe(franja); }
    return caja;
  }

  /* ---------- La historia en la ficha ---------- */
  /*
   * historia({ pasos, dia, creado, verDia }) → elemento
   *   pasos:  del más antiguo al más reciente, como los da /tiempo/pasos
   *   dia:    el día que se está viendo, o null en hoy
   *   creado: «Se creó la oportunidad», para el paso que la dio de alta (el que no trae campos)
   *   verDia(dia, paso): lleva la ficha a ese día. Después de repintarla, enfocarPaso(contenedor) deja el foco en su lugar.
   */
  function historia(cfg) {
    var pasos = (cfg.pasos || []).slice().reverse(), dia = cfg.dia || null, enteros = false, caja = nodo('div', { class: 'era-h-caja' });
    if (!pasos.length) { caja.append(nodo('p', { class: 'era-h-quien', texto: 'Sin cambios registrados.' })); return caja; }
    var aqui = dia ? pasos.findIndex(function (p) { return diaDePaso(p) <= dia; }) : 0;  // el último paso de ese día: el día se ve como quedó al cierre
    function pintar() {
      var corte = enteros || pasos.length <= 7 ? pasos.length : Math.max(6, aqui + 1), ol = nodo('ol', { class: 'era-h' });
      if (dia && aqui !== 0) { ol.append(nodo('li', { class: 'era-h-corte', texto: 'Después del ' + largo(dia) })); }
      pasos.slice(0, corte).forEach(function (p, i) {
        var luego = dia && (aqui < 0 || i < aqui), alta = i === pasos.length - 1 && !(p.campos || []).length;
        ol.append(nodo('li', { class: i === aqui ? 'era-h-aqui' : luego ? 'era-h-luego' : null }, [
          nodo('div', { class: 'era-h-cab' }, [nodo('b', { texto: momento(p) }), i === aqui ? nodo('span', { tabindex: '-1', texto: dia ? 'Así lo estás viendo' : 'Así está hoy' }) : cfg.verDia ? enlace('Ver ese día', function () { cfg.verDia(diaDePaso(p), p); }, { 'aria-label': 'Ver ese día: ' + momento(p) }) : null]),
          nodo('p', { texto: textoPaso(p, alta ? cfg.creado : null) }), nodo('p', { class: 'era-h-quien', texto: p.quien || 'Sin registro de quién' })]));
      });
      caja.replaceChildren(ol);
      if (corte < pasos.length) { caja.append(enlace('Ver los ' + pasos.length + ' pasos', function () { enteros = true; pintar(); var b = caja.querySelectorAll('li:not(.era-h-corte)')[corte].querySelector('button'); if (b) { b.focus(); } })); }
    }
    pintar(); return caja;
  }
  function enfocarPaso(contenedor) { var e = contenedor && contenedor.querySelector('.era-h-aqui .era-h-cab span'); if (e) { e.focus({ preventScroll: true }); } return !!e; }

  /* ---------- Textos comunes del pasado: los mismos en los tres sistemas ---------- */
  var textos = Object.freeze({
    asiEstaba: function (dia, completaDesde) { return 'Así estaba el ' + largo(dia) + '. Sólo lectura.' + (completaDesde && dia < completaDesde ? ' La historia está completa desde el ' + largo(completaDesde) + '.' : ''); },
    comparacion: 'Comparación. Sólo lectura.',
    pestana: function (dia, nombre) { return largo(dia) + '. ' + nombre; },
    valorDeHoy: function (desde) { return 'Valor de hoy. No tiene historia antes del ' + largo(desde) + '.'; },
    columnaDeHoy: function (nombre) { return nombre + ' (valor de hoy)'; },
    noExistia: function (dia, creado) { return 'Este registro todavía no existía el ' + largo(dia) + '.' + (creado ? ' Se creó el ' + largo(creado) + '.' : ''); },
    sinRegistros: function (varios) { return 'Ese día no había ' + varios + '.'; },
    soloConsulta: 'En otro día sólo se consulta.',
    soloCaptura: 'Esta pantalla es para capturar. En otro día sólo se consulta.'
  });
  /* El aviso que toma el lugar de los botones que escriben: soloLectura(volver) o soloLectura(volver, true) si la pantalla sólo captura */
  function soloLectura(volver, captura) {
    return nodo('p', { class: 'era-p-aviso' }, [captura ? textos.soloCaptura : textos.soloConsulta, ' ', nodo('button', { type: 'button', class: 'era-c-boton', texto: 'Volver a hoy', onclick: function () { volver(); } })]);
  }

  var api = Object.freeze({
    version: '2.1.8', crear: crear, comparar: comparar, unirPasos: unirPasos, comparacion: comparacion, historia: historia, enfocarPaso: enfocarPaso,
    soloLectura: soloLectura, textos: textos, agrupar: agrupar, mesesVisibles: mesesVisibles, tramo: tramo, mesAnterior: mesAnterior,
    esDia: esDia, sumarDias: sumarDias, largo: largo, conSemana: conSemana, diaMexico: diaMexico, horaMexico: horaMexico, diaDePaso: diaDePaso
  });
  if (typeof module === 'object' && module.exports) { module.exports = api; } else { raiz.eraTiempo = api; }
})(typeof window === 'object' ? window : this);
