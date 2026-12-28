// El cierre por inactividad cuando el equipo estuvo suspendido: al despertar, una tecla o un clic pueden llegar antes que la revisión de cada
// medio segundo, y no deben reiniciar un plazo que ya se cumplió. El aviso y el cierre en la página están en pruebas/e2e/prueba_e2e.py (R01).
// Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { vigilarInactividad } from "../../src/inactividad.js";

const MINUTO = 60000;
const evento = (tipo, datos) => Object.assign(new Event(tipo, { cancelable: true }), datos);
const LLEGA = { "una tecla": () => evento("keydown", { key: "a" }), "un clic": () => evento("pointerdown"), "un desplazamiento": () => evento("wheel") };

// Lo que la vigilancia usa de la página, con 15 minutos de plazo y aviso un minuto antes. La hora sólo cambia con «pasan» y la revisión sólo corre con «revisa»
function vigilada(t) {
  const nodo = () => Object.assign(new EventTarget(), { hidden: true, textContent: "", classList: { toggle() {} }, setAttribute() {}, focus() { document.activeElement = this; } });
  const nodos = { "#avisoVelo": nodo(), "#avisoSesion": nodo(), "#avisoCuenta": nodo(), "#btnSeguir": nodo() };
  const antes = globalThis.document;
  globalThis.document = Object.assign(new EventTarget(), { querySelector: s => nodos[s], contains: () => true, hidden: false, activeElement: null, body: { dataset: {}, removeAttribute() {} } });
  t.after(() => { globalThis.document = antes; });
  t.mock.timers.enable({ apis: ["setInterval"] });
  let hora = 0, cierres = 0;
  vigilarInactividad({ limiteMs: 15 * MINUTO, avisoMs: MINUTO, cerrar: () => { cierres++; }, ahora: () => hora });
  return {
    pasan: minutos => { hora += minutos * MINUTO; },
    revisa: () => t.mock.timers.tick(500),
    llega: e => { document.dispatchEvent(e); return e; },
    seguir: () => nodos["#btnSeguir"].dispatchEvent(evento("click")),
    estado: () => (cierres === 1 ? "cerrada" : cierres ? `cerrada ${cierres} veces` : nodos["#avisoSesion"].hidden ? "abierta" : "aviso")
  };
}

for (const [que, crear] of Object.entries(LLEGA))
  for (const [minutos, queda] of [[13, "abierta"], [14.5, "aviso"], [16, "cerrada"], [600, "cerrada"]])
    test(`inactividad: tras ${minutos} minutos llega ${que} antes que la revisión, y la sesión queda así: ${queda}`, t => {
      const p = vigilada(t);
      p.pasan(minutos); p.llega(crear());
      assert.equal(p.estado(), queda);
      p.pasan(1); p.revisa(); // lo que llegó sólo reinició el plazo si todavía no tocaba el aviso
      assert.equal(p.estado(), queda === "abierta" ? "abierta" : "cerrada");
    });

test("inactividad: «Seguir trabajando» reinicia el plazo si no se ha cumplido; si el equipo se suspendió con el aviso a la vista, la sesión se cierra", t => {
  const p = vigilada(t);
  p.pasan(14.5); p.revisa(); assert.equal(p.estado(), "aviso");
  p.seguir(); assert.equal(p.estado(), "abierta");
  p.pasan(14.5); p.revisa(); assert.equal(p.estado(), "aviso");
  p.pasan(5); p.seguir(); assert.equal(p.estado(), "cerrada");
});

test("inactividad: la tecla que hace salir el aviso o que cierra la sesión no hace nada más; con el aviso a la vista, Intro sí lo contesta", t => {
  const p = vigilada(t), intro = () => p.llega(evento("keydown", { key: "Enter" })).defaultPrevented;
  p.pasan(14.5);
  assert.deepEqual([intro(), p.estado()], [true, "aviso"]);
  assert.deepEqual([intro(), p.estado()], [false, "aviso"]);
  p.pasan(1);
  assert.deepEqual([intro(), p.estado()], [true, "cerrada"]);
});
