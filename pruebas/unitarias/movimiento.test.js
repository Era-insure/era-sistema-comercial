// La copia del movimiento común (vendor/movimiento) y las reglas del estándar que se leen sin navegador: la copia es idéntica a la
// que se tomó, la página la carga en su orden y la hoja del sistema sólo anima opacidad y transformaciones. El movimiento de cada
// renglón del mapa del director se mide en el navegador, en pruebas/e2e/prueba_diseno_movimiento.py.
// Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const raiz = new URL("../../", import.meta.url);
const leer = r => readFileSync(new URL(r, raiz), "utf8");
const sinFinales = t => t.replace(/\r\n/g, "\n");
const sha256 = t => createHash("sha256").update(sinFinales(t), "utf8").digest("hex");

// Huellas de plataforma/movimiento 1.2.0 en la rama plataforma/movimiento-1-2-0, confirmación f429257. Un defecto de la biblioteca se
// corrige allá y se vuelve a copiar: si esta prueba falla, la copia cambió y no se debe ajustar la huella para que pase
const ORIGEN = {
  "vendor/movimiento/movimiento.css": "a70448fd5c6e5c68a82f9041d8c3bbf58c6b09764e6a217d5a5b61d3749034ad",
  "vendor/movimiento/movimiento.js": "20fc9f7555d60511507109a3c07e1fe8ca459ad17aad673f3f8b53e1f41d3ece"
};

test("movimiento: la copia es idéntica a la biblioteca 1.2.0 de la que se tomó, sin contar finales de línea", () => {
  const huellas = JSON.parse(leer("vendor/huellas.json")).archivos;
  for (const [ruta, huella] of Object.entries(ORIGEN)) {
    const texto = leer(ruta);
    assert.equal(sha256(texto), huella, `${ruta} cambió respecto de plataforma/movimiento 1.2.0`);
    assert.equal(sha256(sinFinales(texto).replace(/\n/g, "\r\n")), huella, "los finales de línea de Windows no cuentan");
    assert.notEqual(sha256(texto + " "), huella, "un cambio de contenido sí se detecta");
    assert.equal(huellas[ruta].sha256_origen, huella, `${ruta}: vendor/huellas.json dice otra huella`);
    assert.equal(huellas[ruta].version, "1.2.0");
  }
  assert.match(leer("vendor/movimiento/movimiento.js"), /version: '1\.2\.0'/);
});

test("movimiento: la hoja va antes de ui/sistema.css y el programa antes de src/app.js; los tres velos son de la biblioteca", () => {
  const html = leer("index.html");
  const orden = ["vendor/movimiento/movimiento.css", "ui/sistema.css", "vendor/movimiento/movimiento.js", "src/app.js"].map(x => html.search(new RegExp(`(?:href|src)="${x}"`)));
  assert.ok(orden.every(i => i > 0), "falta un recurso");
  assert.deepEqual(orden, [...orden].sort((a, b) => a - b));
  for (const id of ["velo", "scrim", "avisoVelo"]) assert.match(html, new RegExp(`<div class="[^"]*\\bera-velo\\b[^"]*" id="${id}" aria-hidden="true"></div>`), id);
});

// Criterio 18 del director: nada anima ancho, alto, margen, posición ni el radio del desenfoque
function animacionesProhibidas(css) {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const malas = [];
  const vale = p => ["opacity", "transform", "none", "background-color", "color", "border-color", "visibility"].includes(p); // «visibility» no mueve nada: cambia de golpe al final
  for (const [, valor] of limpio.matchAll(/transition(?:-property)?:([^;}]+)/g))
    for (const parte of valor.split(/,(?![^(]*\))/)) { const p = parte.trim().split(/\s+/)[0]; if (!vale(p)) malas.push(`transition: ${parte.trim()}`); }
  for (const [, nombre, cuerpo] of limpio.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g))
    for (const [, p] of cuerpo.matchAll(/([\w-]+)\s*:/g)) if (!vale(p)) malas.push(`@keyframes ${nombre}: ${p}`);
  return malas;
}
test("movimiento: ui/sistema.css sólo anima opacidad, transformaciones y colores (CM-21 y criterio 18)", () => {
  assert.deepEqual(animacionesProhibidas(leer("ui/sistema.css")), []);
  // La propia comprobación: la regla anterior de la barra lateral se detecta
  assert.deepEqual(animacionesProhibidas(".a{transition:width .18s ease,box-shadow .18s ease}.b{transition:margin-left .18s ease}@keyframes x{0%{left:0}100%{left:9px}}"),
    ["transition: width .18s ease", "transition: box-shadow .18s ease", "transition: margin-left .18s ease", "@keyframes x: left", "@keyframes x: left"]);
});

test("movimiento: el código sólo llama a la biblioteca desde src/dom.js y nunca anima dentro de render() ni de mostrarVista()", () => {
  for (const f of ["src/app.js", "src/inactividad.js", "src/vistas/tablero.js", "src/vistas/consulta.js", "src/vistas/registro.js", "src/vistas/registros.js", "src/vistas/fichas.js", "src/vistas/meta.js", "src/vistas/tiempo.js", "src/comparacion.js"])
    assert.doesNotMatch(leer(f), /eraMovimiento|startViewTransition|\.animate\(/, f);
  const app = sinFinales(leer("src/app.js"));
  for (const nombre of ["render", "pintarSeccion", "mostrarVista"]) {
    const cuerpo = app.split(`function ${nombre}(`)[1].split("\n}\n")[0].replace(/onclick: \(\) => fundir\(.*/g, "");
    assert.doesNotMatch(cuerpo, /fundir\w*\(/, `${nombre} no debe abrir una transición: al imprimir, el reporte se pinta en el mismo instante`);
  }
});
