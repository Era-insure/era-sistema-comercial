// Va en el encabezado, antes de pintar: sólo con guiones se enseña una vista a la vez. Si manual.js no llegó, todo queda a la vista, en orden
(() => {
  const clases = document.documentElement.classList;
  clases.replace("sin-js", "con-js");
  addEventListener("load", () => { if (!clases.contains("lista")) clases.replace("con-js", "sin-js"); });
})();
