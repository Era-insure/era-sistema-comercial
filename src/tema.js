// Pone el tema antes de pintar la primera pantalla: src/app.js llega después y, con el tema oscuro, se veía un destello blanco.
// Va sin «defer» ni módulo, y con la misma regla que conectarControles() de src/app.js
(() => {
  let tema = null;
  try { tema = localStorage.getItem("sistemaComercialERA.tema"); } catch { /* sin almacenamiento */ }
  document.documentElement.dataset.bsTheme = tema === "dark" || (tema == null && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
})();
