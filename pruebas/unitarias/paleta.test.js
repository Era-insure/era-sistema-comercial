// Paleta homologada de los sistemas de ERA (1.7.0): blanco, índigo, morado, lila y naranja. Desde la 1.9.0 los colores viven en la casa común
// (vendor/diseno/era.css) y nada de la página los repite
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const raiz = new URL("../../", import.meta.url);
const leer = r => readFileSync(new URL(r, raiz), "utf8");
const archivos = carpeta => readdirSync(new URL(carpeta, raiz), { recursive: true, withFileTypes: true })
  .filter(f => f.isFile() && /\.(js|css|html)$/.test(f.name)).map(f => [`${carpeta}${f.name}`, readFileSync(`${f.parentPath}/${f.name}`, "utf8")]);
const PAGINA = [...archivos("src/"), ...archivos("ui/"), ...["manual/manual.css", "index.html", "validacion.html", "redirect.html"].map(r => [r, leer(r)])];

test("ningún archivo de la página conserva los colores anteriores", () => {
  const anteriores = /#(?:6855FF|5442E6|4535C7|8F82FF|B3AAFF|0B2545|13315A|E09B12|0E9F9A|AD5700|646F84|7C93B8|1B1F27)\b|rgba?\(\s*(?:11,\s*37,\s*69|104,\s*85,\s*255)/i;
  assert.deepEqual(PAGINA.filter(([, t]) => anteriores.test(t)).map(([r]) => r), []);
});

test("los colores de la marca son los homologados y salen de la casa", () => {
  const css = leer("vendor/diseno/era.css");
  for (const [token, valor] of Object.entries({ indigo: "#140D56", morado: "#4B22F3", lila: "#6556FD", naranja: "#FC6F37" })) assert.match(css, new RegExp(`--casa-${token}:${valor};`));
  assert.match(leer("manual/manual.css"), /--indigo:#140D56; --morado:#4B22F3; --lila:#6556FD; --naranja:#FC6F37;/);
});

// Un color se cambia en un solo lugar: vendor/diseno/era.css. Los únicos escritos aquí son los del botón de Microsoft, que fija su guía de marca, y los de su logotipo
test("ningún color se escribe a mano fuera de la casa", () => {
  const color = /#[0-9A-F]{6}\b|#[0-9A-F]{3}\b|\brgba?\(|\bhsla?\(/gi, sinNotas = t => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const hoja = sinNotas(leer("ui/sistema.css")).split("\n").filter(l => !l.includes(".btn-ms"));
  assert.deepEqual(hoja.flatMap(l => l.match(color) || []), []);
  const codigo = [...archivos("src/")].flatMap(([r, t]) => (sinNotas(t).split("\n").filter(l => !/\[\[1, 1, "#F25022"\]/.test(l)).join("\n").match(/"#[0-9A-F]{6}"/gi) || []).map(c => `${r} ${c}`));
  assert.deepEqual(codigo, []);
});
