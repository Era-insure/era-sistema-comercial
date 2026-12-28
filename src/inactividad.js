// Cierre de sesión por inactividad (requisito R01 de la matriz de controles; control C25, libro de
// auditoría operativa, capítulo 36). Tras «limiteMs» sin teclado, ratón, toque ni desplazamiento,
// se llama a «cerrar» (que borra los datos de la pantalla y el token). «avisoMs» antes aparece un
// aviso con cuenta regresiva y el botón «Seguir trabajando»; mientras el aviso está abierto sólo
// ese botón reinicia el tiempo, para que un movimiento accidental no deje la sesión abierta.
import { $, velar } from "./dom.js";

const EVENTOS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"];

export function vigilarInactividad({ limiteMs, avisoMs, cerrar, ahora = () => Date.now() }) {
  let ultima = ahora(), avisando = false, cerrada = false, reloj = null, foco = null;
  const velo = $("#avisoVelo"), aviso = $("#avisoSesion"), cuenta = $("#avisoCuenta"), boton = $("#btnSeguir");

  const actividad = e => {
    if (cerrada) return;
    // Sólo se reinicia antes del aviso. Si el equipo estuvo suspendido, esto puede llegar antes que la revisión: entonces se cierra, o sale el aviso
    const yaAvisaba = avisando;
    if (!yaAvisaba && ahora() - ultima < limiteMs - avisoMs) { ultima = ahora(); return; }
    revisar();
    if (e.type !== "keydown") return;
    // Con el aviso abierto, el teclado sólo es suyo: ninguna tecla llega a lo que está detrás (Escape cerraba la ficha y perdía el foco),
    // y la que lo hizo salir no lo contesta
    e.stopPropagation();
    if (!yaAvisaba || cerrada || e.key === "Tab") e.preventDefault();
    if (e.key === "Tab") boton.focus();
  };
  function ocultarAviso() {
    avisando = false;
    aviso.hidden = true; velar(velo, false);
    document.body.removeAttribute("data-aviso-inactividad");
    if (foco && document.contains(foco)) foco.focus({ preventScroll: true });
    foco = null;
  }
  function mostrarAviso(restante) {
    if (!avisando) {
      avisando = true;
      foco = document.activeElement;
      aviso.hidden = false; velar(velo, true);
      document.body.dataset.avisoInactividad = "1";
      boton.focus();
    }
    const s = Math.max(0, Math.ceil(restante / 1000));
    cuenta.textContent = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} minutos` : `${s} ${s === 1 ? "segundo" : "segundos"}`;
  }
  async function revisar() {
    if (cerrada) return;
    const restante = limiteMs - (ahora() - ultima);
    if (restante <= 0) {
      cerrada = true;
      clearInterval(reloj);
      ocultarAviso();
      await cerrar();
      return;
    }
    if (restante <= avisoMs) mostrarAviso(restante);
  }
  boton.addEventListener("click", () => { if (ahora() - ultima >= limiteMs) revisar(); else { ultima = ahora(); ocultarAviso(); } });
  for (const ev of EVENTOS) document.addEventListener(ev, actividad, { capture: true, passive: ev !== "keydown" });
  // La revisión corre cada medio segundo y también al volver a la pestaña (los navegadores frenan
  // los temporizadores de las pestañas ocultas, pero la hora de la última actividad no cambia)
  reloj = setInterval(revisar, 500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(); });

  return {
    detener() { cerrada = true; clearInterval(reloj); ocultarAviso(); for (const ev of EVENTOS) document.removeEventListener(ev, actividad, { capture: true }); },
    reiniciar() { ultima = ahora(); }
  };
}
