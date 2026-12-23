// Manual de uso: tema claro u oscuro (la misma preferencia que el sistema), índice plegable y sección que se está leyendo.
// Sin este programa el manual se lee completo: el índice queda abierto y sólo falta el botón del tema.
(() => {
  const raiz = document.documentElement, boton = document.getElementById("btnTema");
  const pintar = () => { const oscuro = raiz.dataset.bsTheme === "dark"; boton.textContent = oscuro ? "Tema claro" : "Tema oscuro"; };
  boton.hidden = false;
  pintar();
  boton.addEventListener("click", () => {
    raiz.dataset.bsTheme = raiz.dataset.bsTheme === "dark" ? "light" : "dark";
    try { localStorage.setItem("sistemaComercialERA.tema", raiz.dataset.bsTheme); } catch { /* sin almacenamiento: el tema dura lo que la página */ }
    pintar();
  });

  // Índice: siempre abierto en pantallas anchas; plegado en las angostas y al elegir una sección
  const indice = document.getElementById("indice"), angosta = matchMedia("(max-width:1100px)");
  const acomodar = () => { indice.open = !angosta.matches; };
  acomodar();
  angosta.addEventListener("change", acomodar);
  const ligas = new Map([...indice.querySelectorAll("a[href^='#']")].map(a => [a.hash.slice(1), a]));
  indice.addEventListener("click", e => { if (angosta.matches && e.target.closest("a")) indice.open = false; });

  // La sección actual es la última cuyo título ya pasó bajo la barra
  const secciones = [...ligas.keys()].map(id => document.getElementById(id)).filter(Boolean);
  let actual = null, pendiente = false;
  const marcar = () => {
    pendiente = false;
    const fin = innerHeight + scrollY >= raiz.scrollHeight - 2;
    const s = fin ? secciones.at(-1) : secciones.filter(x => x.getBoundingClientRect().top <= 120).at(-1) || secciones[0];
    if (s === actual) return;
    if (actual) ligas.get(actual.id).removeAttribute("aria-current");
    actual = s;
    const liga = ligas.get(s.id);
    liga.setAttribute("aria-current", "true");
    if (!angosta.matches) {
      const r = liga.getBoundingClientRect(), caja = indice.getBoundingClientRect();
      if (r.top < caja.top + 8 || r.bottom > caja.bottom - 8) indice.scrollTop += r.top - caja.top - caja.height / 2;
    }
  };
  addEventListener("scroll", () => { if (!pendiente) { pendiente = true; requestAnimationFrame(marcar); } }, { passive: true });
  marcar();
})();
