// Manual por casos: una pregunta a la vez, con el camino recorrido siempre a la vista. Lo que se elige viaja de la hoja al camino y regresa a su
// lugar; las líneas se dibujan con las posiciones medidas. Sin este programa la página se lee completa y sus ligas funcionan.
(() => {
  const raiz = document.documentElement, mov = window.eraMovimiento;
  const $ = (s, d = document) => d.querySelector(s), $$ = (s, d = document) => [...d.querySelectorAll(s)];
  const angosto = () => innerWidth < 1100;
  const vistas = $$(".vista"), inicio = $("#inicio"), camino = $(".camino"), pregunta = $("#pregunta"), nodo = $("#nodo"), plano = $(".plano"), regresar = $("#btnRegresar");
  const titulo = document.title, NS = "http://www.w3.org/2000/svg";
  const crear = (nombre, clase, texto) => { const e = document.createElement(nombre); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };

  /* ---------- Líneas ---------- */
  const T = Math.tan(55 * Math.PI / 180); // el ángulo del rayo de ERA
  const lineaCamino = document.createElementNS(NS, "svg");
  lineaCamino.setAttribute("class", "linea-camino"); lineaCamino.setAttribute("aria-hidden", "true"); lineaCamino.setAttribute("focusable", "false");
  plano.prepend(lineaCamino);
  function lienzo(svg) {
    svg.replaceChildren();
    const o = svg.getBoundingClientRect(), v = n => getComputedStyle(raiz).getPropertyValue(n).trim();
    const poner = (forma, atributos) => { const e = document.createElementNS(NS, forma); for (const [k, x] of Object.entries(atributos)) e.setAttribute(k, x); svg.append(e); };
    return {
      v, caja: e => { const r = e.getBoundingClientRect(); return { izq: r.left - o.left, der: r.right - o.left, arriba: r.top - o.top, abajo: r.bottom - o.top, x: (r.left + r.right) / 2 - o.left, y: (r.top + r.bottom) / 2 - o.top }; },
      trazo: (d, color, ancho) => poner("path", { d, stroke: color, "stroke-width": ancho, "stroke-linejoin": "round" }),
      punto: (x, y, r, color) => poner("circle", { cx: x, cy: y, r, fill: color })
    };
  }
  function dibujar() {
    if (!actual) return;
    const { v, caja, trazo, punto } = lienzo($(".lineas", actual));
    const linea = v("--linea"), espina = v("--espina"), naranja = v("--naranja");
    if (actual.matches(".decision")) {
      const n = caja(nodo), placas = $$(".placa", actual).map(caja);
      if (angosto()) {
        const fin = Math.max(...placas.map(p => p.abajo));
        trazo(`M${n.x} ${n.y}V${fin - 20 * T}`, linea, 2);
        for (const p of placas) trazo(`M${n.x} ${p.abajo - 20 * T}L${n.x + 20} ${p.abajo}H${p.der}`, linea, 2);
      } else {
        // 55 grados; si no cabe en el canal, lo necesario para que la línea llegue antes que su placa
        const t = Math.max(T, Math.max(...placas.map(p => Math.abs(p.abajo - n.y))) / (placas[0].izq - n.x - 12));
        for (const p of placas) trazo(`M${n.x} ${n.y}L${n.x + Math.abs(p.abajo - n.y) / t} ${p.abajo}H${p.der}`, linea, 2);
      }
    } else {
      const h = caja($(".titulo", actual)), orilla = angosto() ? 0 : caja(plano).der, x = orilla + parseFloat(v("--eje"));
      const partes = $$(".parte > h3", actual), fin = caja($(".sigue h3", actual) || partes.at(-1)).y;
      trazo(`M${orilla} ${h.abajo}H${h.der}`, espina, 4);
      trazo(`M${x - 24} ${h.abajo}L${x} ${h.abajo + 24 * T}V${fin}`, espina, 4);
      for (const p of partes) punto(x, caja(p).y, 8, espina);
      const bif = $(".bifurca h3", actual), queda = $(".queda h3", actual), sigue = $(".sigue h3", actual);
      const ramal = p => trazo(`M${x} ${p.abajo - 20 * T}L${x + 20} ${p.abajo}H${p.der}`, linea, 2);
      if (bif) { $$(".bifurca li", actual).map(caja).forEach(ramal); punto(x, caja(bif).y, 12, naranja); }
      if (sigue) {
        const ps = $$(".sigue .placa", actual).map(caja), y = caja(sigue).y;
        if (ps.length) trazo(`M${x} ${y}V${ps.at(-1).abajo - 20 * T}`, linea, 2);
        ps.forEach(ramal);
        punto(x, caja(queda).y, 12, espina); punto(x, caja(queda).y, 5, v("--papel"));
        punto(x, y, bif ? 8 : 12, bif ? espina : naranja); // la decisión del caso: una sola
      }
    }
    dibujarCamino();
  }
  function dibujarCamino() {
    const { v, caja, trazo } = lienzo(lineaCamino), lila = v("--lila"), x = angosto() ? 22 : 42;
    const desde = camino.childElementCount ? caja(camino).arriba + 4 : null;
    if (!actual.matches(".decision")) { if (desde != null) trazo(`M${x} ${desde}V${caja(camino).abajo - 8}`, lila, 4); return; }
    const n = caja(nodo);
    if (angosto()) { if (desde != null) trazo(`M${x} ${desde}V${n.y - 10 * T}L${n.x} ${n.y}`, lila, 4); return; }
    trazo(desde == null ? `M0 ${n.y}H${n.x}` : `M${x} ${desde}V${n.y - 16 * T}L${x + 16} ${n.y}H${n.x}`, lila, 4);
  }

  /* ---------- Vistas y camino ---------- */
  // El camino es una lista de tramos: la pregunta, lo que se respondió, desde qué vista y a cuál llevó
  const destino = id => { const e = id ? document.getElementById(id) : inicio; const v = e?.closest(".vista") || inicio; return { v, parte: e && e !== v && e.matches(".parte") ? e : null }; };
  function rutaDe(v) {
    const tramos = [];
    for (let x = v; x.dataset.de; x = document.getElementById(x.dataset.de)) tramos.unshift({ p: document.getElementById(x.dataset.de).dataset.pregunta, t: x.dataset.respuesta, de: x.dataset.de, a: x.id });
    return tramos;
  }
  // Lo cerrado se puede encontrar con la búsqueda del navegador, pero un lector de pantalla no oye 47 secciones vacías
  function esconder(v, si) {
    if (si) { v.setAttribute("hidden", "until-found"); v.setAttribute("aria-hidden", "true"); } else { v.removeAttribute("hidden"); v.removeAttribute("aria-hidden"); }
  }
  let actual = null, estado = { n: 0, id: "", tramos: [], y: 0 };

  function pintar(e) {
    const { v } = destino(e.id);
    vistas.forEach(x => esconder(x, x !== v));
    actual = v; estado = e;
    document.body.className = v === inicio ? "es-inicio" : v.matches(".caso") ? "es-caso" : v.matches(".consulta") ? "es-consulta" : "";
    camino.replaceChildren(...e.tramos.map((t, i) => {
      const li = crear("li"), a = crear("a", "", t.t), ultimo = i === e.tramos.length - 1;
      a.href = `#${t.de}`; a.dataset.tramo = i; a.setAttribute("aria-label", `${t.p} ${t.t}. Regresar a esta pregunta`);
      if (ultimo) { li.className = "ultimo"; a.className = "placa"; }
      li.append(crear("small", "", t.p), a);
      return li;
    }));
    pregunta.textContent = v.dataset.pregunta || "";
    regresar.hidden = v === inicio;
    document.title = v === inicio ? titulo : `${v.dataset.pregunta || $(".titulo", v).textContent} · ${titulo}`;
  }
  const colocar = (e, y) => { const { v, parte } = destino(e.id); if (y == null && parte) parte.scrollIntoView(); else scrollTo(0, y || 0); dibujar(); return parte || (v.matches(".decision") ? pregunta : $(".titulo", v)); };
  const placaDe = (v, t) => $$(".placa", v).find(p => p.getAttribute("href") === `#${t.a}` && p.textContent === t.t) || $$(".placa", v).find(p => p.getAttribute("href") === `#${t.a}`);

  // Lleva de una vista a otra. origen: la placa que viaja; llegada: a dónde. Sin placa, cambia toda la página en su lugar
  let vuelta = 0;
  function cambiar(e, { origen = null, llegada = null, y = null, foco = null } = {}) {
    const mia = ++vuelta, limpiar = () => {
      raiz.classList.remove("viaje", "entrada");
      for (const c of ["sale", "llega", "sale-pregunta", "llega-pregunta", "elegida"]) for (const x of $$(`.${c}`)) x.classList.remove(c);
    };
    limpiar();
    const actualizar = () => {
      if (origen) { actual.classList.remove("sale"); pregunta.classList.remove("sale-pregunta"); }
      pintar(e);
      const f = colocar(e, y), suya = foco && foco();
      if (origen) { actual.classList.add("llega"); pregunta.classList.add("llega-pregunta"); if (suya) suya.classList.add("elegida"); }
      (suya || f).focus({ preventScroll: true });
    };
    if (origen) {
      raiz.classList.add("viaje"); raiz.classList.toggle("entrada", actual === inicio || destino(e.id).v === inicio); // la portada cambia de forma: su línea y su rótulo esperan
      origen.classList.add("elegida"); actual.classList.add("sale"); pregunta.classList.add("sale-pregunta");
    }
    const fin = origen ? mov.compartido(origen, llegada, actualizar) : mov.fundido(actualizar);
    return Promise.resolve(fin).catch(() => {}).then(() => { if (mia === vuelta) limpiar(); });
  }

  // Avanzar: la respuesta pasa al camino
  function avanzar(a, id) {
    const { v } = destino(id);
    guardarAltura();
    let e, origen = null;
    if (v === inicio || v.matches(".consulta")) e = { n: estado.n + 1, id, tramos: [], y: 0 };
    else if (a?.matches(".placa")) {
      origen = a;
      const p = actual.dataset.pregunta || (a.closest(".bifurca") ? "No era ese caso" : "Y ahora");
      e = { n: estado.n + 1, id, tramos: [...estado.tramos, { p, t: a.textContent, de: actual.id, a: v.id }], y: 0 };
    } else e = { n: estado.n + 1, id, tramos: rutaDe(v), y: 0 };
    history.pushState(e, "", `#${id}`);
    return cambiar(e, origen ? { origen, llegada: () => $(".camino .ultimo .placa") } : {});
  }
  // Regresar: la última respuesta vuelve a su lugar en la lista, donde queda con el foco
  function volver(e, y) {
    const ultimo = estado.tramos.at(-1), { v } = destino(e.id);
    const viaja = ultimo && ultimo.de === v.id && $(".camino .ultimo .placa");
    const suya = () => ultimo && placaDe(v, ultimo);
    return cambiar(e, { origen: viaja || null, llegada: suya, y, foco: viaja ? suya : null });
  }
  const guardarAltura = () => history.replaceState({ ...estado, y: scrollY }, "");

  document.addEventListener("click", ev => {
    const a = ev.target.closest("a[href^='#']");
    if (!a || ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey || a.matches(".saltar")) return;
    const id = decodeURIComponent(a.hash.slice(1)), tramo = a.dataset.tramo;
    if (!document.getElementById(id)) return;
    ev.preventDefault();
    if (tramo != null) {
      guardarAltura();
      const e = { n: estado.n + 1, id, tramos: estado.tramos.slice(0, Number(tramo)), y: 0 };
      history.pushState(e, "", `#${id}`);
      volver(e, 0);
    } else if (destino(id).v === actual) { const { parte } = destino(id); if (parte) { parte.scrollIntoView(); parte.focus({ preventScroll: true }); } else scrollTo(0, 0); history.replaceState({ ...estado, id }, "", `#${id}`); }
    else avanzar(a, id);
  });
  // «Regresar» hace lo mismo que «Atrás» del navegador; si se entró por una liga directa, sube a la pregunta anterior
  regresar.addEventListener("click", () => {
    if (estado.n > 0) { history.back(); return; }
    const t = estado.tramos.at(-1), id = t ? t.de : "inicio", e = { n: 0, id, tramos: estado.tramos.slice(0, -1), y: 0 };
    history.replaceState(e, "", `#${id}`);
    volver(e, 0);
  });
  addEventListener("popstate", ev => {
    // Sin estado es una dirección nueva, escrita o pegada en la barra: avanza y se queda en su parte, no arriba
    const nueva = !ev.state, id = decodeURIComponent(location.hash.slice(1)), e = ev.state || { n: estado.n + 1, id, tramos: rutaDe(destino(id).v), y: 0 }, y = nueva ? null : e.y || 0;
    if (nueva) history.replaceState(e, "");
    if (visor.open) cerrarVisor(false);
    if (destino(e.id).v === actual) { estado = e; colocar(e, y); return; }
    if (e.n < estado.n) { volver(e, y); return; }
    const t = e.tramos.at(-1), origen = t && t.de === actual.id ? placaDe(actual, t) : null;
    cambiar(e, { origen, llegada: () => $(".camino .ultimo .placa"), y });
  });
  // La búsqueda del navegador también encuentra lo que está en un caso cerrado: lo abre donde está el texto
  document.addEventListener("beforematch", ev => {
    const v = ev.target.closest?.(".vista");
    // Si la dirección ya es la de ese caso, no fue la búsqueda: alguien la escribió en la barra y «popstate» lo está abriendo
    if (!v || v === actual || destino(decodeURIComponent(location.hash.slice(1))).v === v) return;
    guardarAltura();
    const e = { n: estado.n + 1, id: v.id, tramos: rutaDe(v), y: 0 };
    history.pushState(e, "", `#${v.id}`);
    pintar(e); dibujar();
  });

  /* ---------- Capturas: la lupa sigue al cursor y el clic las abre completas ---------- */
  const visor = $("#visor"), grande = $("img", visor), velo = $("#velo");
  let abierta = null;
  document.addEventListener("click", ev => {
    const a = ev.target.closest(".captura");
    if (!a || ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    const img = $("img", a), w = Number(img.getAttribute("width")), h = Number(img.getAttribute("height"));
    abierta = a;
    const abrir = () => {
      const k = angosto() ? 1 : Math.min(1.5, (innerWidth - 64) / w, (innerHeight - 124) / h); // los archivos están al 150 %
      grande.src = img.src; grande.alt = img.alt; grande.width = Math.round(w * k); grande.height = Math.round(h * k);
      $("#visorPie").textContent = $("figcaption", a.parentElement)?.textContent || "";
      mov.velo(velo, true); visor.showModal();
      return grande.decode().catch(() => {});
    };
    if (angosto()) mov.fundido(abrir); else mov.compartido(img, () => grande, abrir);
  });
  function cerrarVisor(animar = true) {
    const a = abierta, cerrar = () => { mov.velo(velo, false); visor.close(); a?.focus({ preventScroll: true }); };
    if (!animar) { cerrar(); return; }
    if (angosto()) mov.fundido(cerrar); else mov.compartido(grande, () => a && $("img", a), cerrar);
  }
  $("#btnCerrar").addEventListener("click", () => cerrarVisor());
  visor.addEventListener("click", ev => { if (ev.target === visor) cerrarVisor(); });
  visor.addEventListener("cancel", ev => { ev.preventDefault(); cerrarVisor(); });

  if (matchMedia("(hover:hover) and (pointer:fine)").matches) {
    const lupa = crear("span", "lupa"), dentro = new Image(), LADO = 116, ZOOM = 2;
    lupa.setAttribute("aria-hidden", "true"); dentro.alt = ""; lupa.append(dentro);
    document.addEventListener("pointermove", ev => {
      const a = ev.pointerType === "mouse" && !visor.open ? ev.target.closest?.(".captura") : null, img = a && $("img", a);
      const r = img?.getBoundingClientRect();
      // Sólo si el archivo trae más detalle del que se ve
      if (!a || r.width * 1.4 > Number(img.getAttribute("width")) * 1.5) { lupa.classList.remove("visible"); return; }
      if (lupa.parentElement !== a) { lupa.classList.remove("visible"); a.append(lupa); dentro.src = img.src; lupa.getBoundingClientRect(); }
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      dentro.style.width = `${r.width}px`;
      dentro.style.transform = `translate(${LADO - x * ZOOM}px,${LADO - y * ZOOM}px) scale(${ZOOM})`;
      lupa.style.translate = `${x - LADO - 4}px ${y - LADO - 4}px`;
      lupa.classList.add("visible");
    });
    document.addEventListener("pointerleave", () => lupa.classList.remove("visible"));
    addEventListener("scroll", () => lupa.classList.remove("visible"), { passive: true });
  }

  /* ---------- Tema: la misma preferencia que el sistema ---------- */
  const tema = $("#btnTema"), oscuro = () => raiz.dataset.bsTheme === "dark", rotular = () => { tema.textContent = oscuro() ? "Tema claro" : "Tema oscuro"; };
  tema.hidden = false; rotular();
  tema.addEventListener("click", () => mov.fundido(() => {
    raiz.dataset.bsTheme = oscuro() ? "light" : "dark";
    try { localStorage.setItem("sistemaComercialERA.tema", raiz.dataset.bsTheme); } catch { /* sin almacenamiento: dura lo que la página */ }
    rotular(); dibujar();
  }));

  /* ---------- Impresión: desde un caso sale ese caso; desde las preguntas o la consulta, el manual completo ---------- */
  addEventListener("beforeprint", () => { if (!actual.matches(".caso")) for (const v of vistas) esconder(v, false); for (const i of $$("img[loading=lazy]")) i.loading = "eager"; });
  addEventListener("afterprint", () => { for (const v of vistas) esconder(v, v !== actual); dibujar(); });

  /* ---------- Arranque ---------- */
  history.scrollRestoration = "manual";
  const id = decodeURIComponent(location.hash.slice(1)), previo = history.state?.tramos ? history.state : { n: 0, id: document.getElementById(id) ? id : "inicio", tramos: rutaDe(destino(id).v), y: 0 };
  pintar(previo);
  raiz.classList.add("lista");
  history.replaceState(previo, "");
  colocar(previo, previo.y || null);
  new ResizeObserver(() => dibujar()).observe($(".mn"));
  document.fonts.ready.then(dibujar);
})();
