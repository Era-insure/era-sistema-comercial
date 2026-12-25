// La casa ERA en la página: la copia de plataforma/diseno (vendor/diseno), el orden en que se carga y que la página ya no necesita estilos en línea.
// Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const raiz = new URL("../../", import.meta.url);
const leer = r => readFileSync(new URL(r, raiz));
const texto = r => leer(r).toString("utf8").replace(/\r\n/g, "\n");
const archivosDe = carpeta => Object.fromEntries(readdirSync(new URL(carpeta, raiz), { recursive: true, withFileTypes: true }).filter(f => f.isFile() && /\.(js|css)$/.test(f.name))
  .map(f => { const r = `${carpeta}${`${f.parentPath}/${f.name}`.replace(/[\\/]+/g, "/").split(`/${carpeta}`).at(-1)}`; return [r, texto(r)]; }));
const PAGINAS = ["index.html", "validacion.html"]; // las que llevan la casa
const DE_LA_CASA = Object.entries(JSON.parse(texto("vendor/huellas.json")).archivos).filter(([r]) => r.startsWith("vendor/diseno/"));

// Un color, una medida o una pieza se corrigen en plataforma/diseno y se vuelven a copiar con herramientas/copiar_diseno.py, que anota la huella de lo que copió
test("diseño: cada archivo de la casa es idéntico al que se copió y dice de qué confirmación salió", () => {
  assert.ok(DE_LA_CASA.some(([r]) => r.endsWith("era.css")) && DE_LA_CASA.some(([r]) => r.endsWith(".woff2")));
  for (const [ruta, h] of DE_LA_CASA) {
    const datos = ruta.endsWith(".woff2") ? leer(ruta) : Buffer.from(texto(ruta), "utf8");
    assert.equal(createHash("sha256").update(datos).digest("hex"), h.sha256_origen, `${ruta} cambió respecto de plataforma/diseno`);
    assert.match(h.origen, /^Rama \S+, confirmación [0-9a-f]{7,}$/);
  }
  assert.deepEqual(readdirSync(new URL("vendor/diseno/", raiz), { recursive: true, withFileTypes: true }).filter(f => f.isFile()).length, DE_LA_CASA.length, "nada en vendor/diseno sin su huella");
});

test("diseño: la casa se carga después de la hoja del sistema, y cada cosa que carga la página trae su integridad", () => {
  for (const pagina of PAGINAS) for (const [, ruta, resto] of texto(pagina).matchAll(/(?:href|src)="(vendor\/[^"]+\.(?:css|js))"([^>]*)>/g)) assert.match(resto, /integrity="sha384-/, `${pagina}: ${ruta}`);
  const formulario = texto("validacion.html"); assert.ok(formulario.indexOf('href="vendor/diseno/era.css"') > formulario.indexOf('href="ui/validacion.css"') && formulario.indexOf('href="ui/validacion.css"') > formulario.indexOf('href="ui/sistema.css"'));
  const html = texto("index.html"), orden = ["vendor/movimiento/movimiento.css", "vendor/tiempo/tiempo.css", "ui/sistema.css", "vendor/diseno/era.css", "vendor/diseno/figuras.css"].map(x => html.indexOf(`href="${x}"`));
  assert.ok(orden.every(i => i > 0)); assert.deepEqual(orden, [...orden].sort((a, b) => a - b));
});

test("diseño: ningún estilo en línea; la política de seguridad ya no los permite", () => {
  const html = PAGINAS.map(texto).join("\n");
  for (const pagina of PAGINAS) { assert.match(texto(pagina), /style-src 'self';/, pagina); assert.doesNotMatch(texto(pagina).replace(/<!--[\s\S]*?-->/g, ""), /unsafe-inline|<style|\sstyle="/, pagina); }
  // Las bibliotecas que inyectaban estilos, o que traían su propio aspecto, ya no están
  for (const nombre of ["tabler", "apexcharts"]) assert.doesNotMatch(html + texto("vendor/huellas.json").replace(/"descripcion".*/, ""), new RegExp(`${nombre}\\b`, "i"), nombre);
});

// Al cambiar la hoja y el marco, el código seguía buscando una caja que ya no existía: quien administra no podía abrir la página con la API (24 de diciembre de 2026)
test("el código no busca una clase que nadie pone", () => {
  const codigo = archivosDe("src/"), propio = Object.values(codigo).join("\n") + ["index.html", "redirect.html", "validacion.html"].map(texto).join("\n"), vendor = Object.values(archivosDe("vendor/")).join("\n");
  const puestas = new Set([...propio.matchAll(/(?:class(?:Name)?|clase)\s*[:=]+\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)|classList\.(?:add|toggle|remove)\("([^"]+)"|class: \[([^\]]*)\]|["'`]([\w-]+(?: [\w-]+)*)["'`]/g)].flatMap(m => m.slice(1).filter(Boolean).join(" ").match(/[\w-]+/g) || []));
  const sueltas = Object.entries(codigo).flatMap(([archivo, t]) => [...t.matchAll(/(?:\$\$?|closest|matches|querySelector(?:All)?)\(\s*(["'`])(.*?)\1/g)]
    .flatMap(m => (m[2].replace(/\[[^\]]*\]|\$\{[^}]*\}/g, "").match(/\.[a-zA-Z][\w-]*/g) || []).map(c => c.slice(1)).filter(c => !puestas.has(c) && !vendor.includes(c)).map(c => `${archivo}: .${c}`)));
  assert.deepEqual(sueltas, []);
});

test("ninguna hoja usa un valor que nadie define", () => {
  const casa = texto("vendor/diseno/era.css") + texto("vendor/tiempo/tiempo.css") + texto("vendor/movimiento/movimiento.css"), codigo = Object.values(archivosDe("src/")).join("\n");
  for (const hoja of ["ui/sistema.css", "ui/validacion.css"]) {
    // Las figuras sólo se cargan en la página principal
    const t = texto(hoja), figuras = hoja === "ui/sistema.css" ? texto("vendor/diseno/figuras.css") : "", definidos = new Set([...(casa + figuras + t).matchAll(/(--[\w-]+)\s*:/g), ...codigo.matchAll(/["'`](--[\w-]+)["'`]/g)].map(m => m[1]));
    // «var(--x,algo)» trae su propio remplazo: vale aunque nadie lo defina
    assert.deepEqual([...new Set([...t.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]).filter(v => !definidos.has(v)))], [], hoja);
  }
});

test("cada página carga sólo archivos que existen", () => {
  for (const pagina of ["index.html", "redirect.html", "validacion.html", "manual.html"]) {
    const pide = [...texto(pagina).matchAll(/<(?:link|script|img)\b[^>]*?(?:href|src)="([^"#:]+)"/g)].map(m => m[1].split("?")[0]);
    assert.deepEqual(pide.filter(r => !existsSync(new URL(r, raiz))), [], pagina);
  }
});
