# -*- coding: utf-8 -*-
"""Grabadora del movimiento para las pruebas: se instala antes de que cargue la página y anota, sin cambiar la aplicación, cada
transición de vista (de la página o de una zona, `startViewTransition` del documento o de un elemento) y cada transición de CSS, leyendo `document.getAnimations()` en el momento en
que empiezan. Así las duraciones y las curvas son las que corre el navegador, no las que dice la hoja de estilos.

    c = navegador.new_context(...); c.add_init_script(GRABADORA)
    r = mover(pg, lambda: pg.click("#menu-cuentas"))
    r["n"], r["resumen"]      # 1, [{"tipo": "fundido", "zona": "#principal", "rumbo": "baja", "sale": [(100, 0, "cubic-bezier(…)")], …}]
"""

GRABADORA = r"""(() => {
  if (window.__mov) return;
  const g = window.__mov = { transiciones: [], css: [], pendientes: 0, pausarEn: null, pausadas: [] };
  const nombrados = () => [...document.querySelectorAll('[style*="view-transition-name"]')].filter(e => e.style.viewTransitionName && e.style.viewTransitionName !== 'none');
  const caja = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(x => Math.round(x * 10) / 10); };
  const estado = () => ({ texto: document.body.innerText, vista: document.querySelector('.view:not([hidden])')?.id || null, ficha: !document.querySelector('#drawer').hidden, titulo: document.querySelector('#drTitulo').textContent,
    hora: [...document.querySelectorAll('[data-hora]')].map(e => e.textContent)[0], tema: document.documentElement.dataset.bsTheme, listo: document.body?.dataset.listo });
  // Cómo se nombra la zona: por su identificador o, si no tiene, por el de su sección
  const nombre = z => (z.id ? '#' + z.id : `#${z.closest('.view')?.id} .${z.classList[z.classList.length - 1]}`);
  for (const clase of [Document, Element]) {
   const original = clase.prototype.startViewTransition;
   if (original) clase.prototype.startViewTransition = function (fn) {
    const zona = this === document ? null : this, raiz = zona || document.documentElement;
    const r = { zona: zona && nombre(zona), rumbo: document.documentElement.dataset.rumbo || null, llamada: performance.now(), antes: estado(), origen: nombrados().map(e => [e.textContent.trim(), caja(e)]), destino: [], anims: [], saltada: false };
    g.transiciones.push(r); g.pendientes++;
    const t = original.call(this, () => { r.pinta = performance.now(); const x = fn(); r.pintado = performance.now(); return x; });
    t.ready.then(() => {
      r.lista = performance.now();
      const as = document.getAnimations().filter(a => a.effect?.pseudoElement?.startsWith('::view-transition') && a.effect.target === raiz);
      r.anims = as.map(a => ({ pseudo: a.effect.pseudoElement, nombre: a.animationName, ms: a.effect.getTiming().duration, espera: a.effect.getTiming().delay, curva: a.effect.getKeyframes()[0]?.easing }));
      r.destino = nombrados().map(e => [e.textContent.trim(), caja(e)]); r.despues = estado();
      if (g.pausarEn != null) { for (const a of as) { a.pause(); a.currentTime = a.effect.getTiming().duration * g.pausarEn; } g.pausadas = as; }
    }, () => { r.saltada = true; });
    const fin = () => { r.terminada = performance.now(); g.pendientes--; };
    t.finished.then(fin, fin);
    return t;
   };
  }
  const quien = e => (e.id ? '#' + e.id : '') + '.' + String(e.getAttribute?.('class') || '').trim().split(/\s+/).join('.');
  document.addEventListener('transitionrun', e => {
    const a = e.target.getAnimations?.().find(x => x.transitionProperty === e.propertyName);
    if (a) g.css.push({ de: quien(e.target), propiedad: e.propertyName, ms: a.effect.getTiming().duration, curva: a.effect.getTiming().easing === 'linear' ? a.effect.getKeyframes()[0]?.easing : a.effect.getTiming().easing });
  }, true);
  g.limpiar = () => { g.transiciones.length = 0; g.css.length = 0; };
  g.seguir = () => { g.pausarEn = null; for (const a of g.pausadas) a.finish(); g.pausadas = []; };
  // El tablero dibuja sus gráficas en varios turnos y lo dice al terminar (body[data-graficas]); una versión anterior no pone esa marca
  const dibujando = () => !window.__sinMarca && document.querySelector('.view:not([hidden])')?.id === 'v-tablero' && !('graficas' in document.body.dataset);
  // Quieto: ninguna transición de vista ni de CSS corriendo, ni gráficas por dibujar, durante tres cuadros seguidos
  g.quieto = async () => {
    const cuadro = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    let calma = 0; const t0 = performance.now();
    while (calma < 3 && performance.now() - t0 < 9000) {
      await cuadro();
      const corre = g.pendientes > 0 || dibujando() || document.getAnimations().some(a => a instanceof CSSTransition && a.playState === 'running');
      calma = corre ? 0 : calma + 1;
    }
    return { transiciones: g.transiciones, css: g.css, restos: nombrados().length };
  };
})();"""

SUAVE, SUAVE_MAX = "cubic-bezier(0.33, 0, 0.67, 1)", "cubic-bezier(0.8, 0, 0.2, 1)"
ENTRAR, SALIR = "cubic-bezier(0, 0, 0, 1)", "cubic-bezier(1, 0, 1, 1)"


def tipo(t):
    """fundido, compartido (viajan la imagen vieja y la nueva) o incompleto (falta una de las dos)."""
    p = {a["pseudo"] for a in t["anims"]}
    viejo, nuevo = "::view-transition-old(era-compartido)" in p, "::view-transition-new(era-compartido)" in p
    return "compartido" if viejo and nuevo else "incompleto" if viejo or nuevo or t["origen"] else "fundido"


def resumen(t):
    """Lo que se compara de una transición: tipo, zona (None es la página), rumbo, cómo sale lo de antes y cómo llega lo nuevo (duración,
    espera y curva) y, si viaja algo, su duración y su curva."""
    de = lambda pseudo, nombre="": [a for a in t["anims"] if a["pseudo"] == pseudo and nombre in (a["nombre"] or "")]
    paso = lambda pseudo, *nombres: sorted({(a["ms"], a["espera"], a["curva"]) for n in nombres for a in de(pseudo, n)})
    viaje = de("::view-transition-group(era-compartido)")
    imagen = de("::view-transition-old(era-compartido)", "fade-out") + de("::view-transition-new(era-compartido)", "fade-in")
    return {"tipo": tipo(t), "zona": t["zona"], "rumbo": t["rumbo"], "sale": paso("::view-transition-old(root)", "fade-out", "mv-sale"), "llega": paso("::view-transition-new(root)", "fade-in", "mv-llega"), "viaje": sorted({(a["ms"], a["curva"]) for a in viaje}), "imagen": sorted({a["ms"] for a in imagen})}


def esperado(que, reducido, zona=None, rumbo=None):
    """La página se funde encimada en 200. Una zona cambia en orden: en 100 sale lo de antes y, después, en 200 llega lo nuevo; con rumbo, con la
    curva de entrar, y al terminar («queda») en 250. Con «reducir movimiento», 100 y sin espera."""
    curva = ENTRAR if zona and rumbo else SUAVE
    base = {"tipo": que, "zona": zona, "rumbo": rumbo, "sale": [(100 if zona or reducido else 200, 0, SUAVE)], "llega": [(100 if reducido else 250 if rumbo == "queda" else 200, 100 if zona and not reducido else 0, curva)]}
    if reducido:
        return base | {"viaje": [], "imagen": [100] if que == "compartido" else []}
    return base | {"viaje": [(300, SUAVE_MAX)] if que == "compartido" else [], "imagen": [300] if que == "compartido" else []}


def mover(pg, hacer):
    """Limpia la grabadora, hace la acción y espera a que todo quede quieto. Devuelve las transiciones y lo anotado."""
    pg.evaluate("window.__mov.limpiar()")
    hacer()
    r = pg.evaluate("window.__mov.quieto()")
    vivas = [t for t in r["transiciones"] if not t["saltada"]]
    return {"n": len(r["transiciones"]), "vivas": vivas, "resumen": [resumen(t) for t in vivas], "css": r["css"], "restos": r["restos"], "todas": r["transiciones"]}
