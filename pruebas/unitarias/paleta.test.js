// Paleta homologada de los sistemas de ERA (1.7.0): blanco, índigo, morado, lila y naranja. Nada conserva los colores anteriores, y las gráficas, que
// no leen variables de la hoja de estilos, llevan los mismos valores que ui/sistema.css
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

test("los colores de la marca son los homologados", () => {
  const css = leer("ui/sistema.css");
  for (const [token, valor] of Object.entries({ "era-indigo": "#140D56", "era-morado": "#4B22F3", "era-lila": "#6556FD", "era-naranja": "#FC6F37" })) assert.match(css, new RegExp(`--${token}:${valor};`));
  assert.match(leer("manual/manual.css"), /--indigo:#140D56; --morado:#4B22F3; --lila:#6556FD; --naranja:#FC6F37;/);
});

test("las gráficas usan los valores de la hoja de estilos y nunca el naranja de la acción", () => {
  const css = leer("ui/sistema.css"), js = leer("src/vistas/tablero.js");
  const [claro, oscuro] = [css.slice(0, css.indexOf('[data-bs-theme="dark"]')), css.slice(css.indexOf('[data-bs-theme="dark"]'))];
  const token = (bloque, n) => bloque.match(new RegExp(`--${n}:(#[0-9A-F]{6})`))[1];
  const de = tema => js.match(new RegExp(`${tema}: \\{ principal: "(#\\w+)", segunda: "(#\\w+)", tinta: "(#\\w+)", cuadricula: "(#\\w+)"`)).slice(1);
  for (const [tema, bloque] of [["claro", claro], ["oscuro", oscuro]]) {
    const segunda = css.match(tema === "claro" ? /--g-actuales:#4B22F3; --g-prospectos:(#\w+)/ : /--g-actuales:#6556FD; --g-prospectos:(#\w+)/)[1];
    assert.deepEqual(de(tema), [token(bloque, "bar"), segunda, token(bloque, "tblr-secondary-color"), token(bloque, "border-soft")], tema);
  }
  assert.doesNotMatch(js, /#FC6F37/i);
  assert.match(js, new RegExp(`amarillo: "${token(claro, "era-amarillo")}"`));
});
