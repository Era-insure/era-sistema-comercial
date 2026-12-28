// Configuración: servida por la API, la página usa esa API; en GitHub Pages sigue con los flujos
import test from "node:test";
import assert from "node:assert/strict";
import { conApi, conServidor, pendientesDeConfiguracion } from "../../config/config.js";
import produccion from "../../config/config.produccion.js";

test("servida por la API, la página manda todo a esa dirección, con el registro y la mesa que le dice, y nada a Power Automate", () => {
  const c = conApi(conServidor(produccion, { inquilino: "inq", cliente: "cli", alcances: ["api://cli/Acceso"], mesaUrl: "https://mesa.example" }, "https://comercial.example"));
  assert.deepEqual(Object.keys(c.flujos.urls).sort(), Object.keys(produccion.flujos.urls).sort()); // ninguna operación se queda sin dirección
  assert.deepEqual(Object.values({ ...c.flujos.urls, ...c.flujos.tiempo }).filter(u => !u.startsWith("https://comercial.example/api/v1/")), []);
  assert.deepEqual([c.flujos.alcances, c.entra, c.mesaUrl], [["api://cli/Acceso"], { ...produccion.entra, inquilino: "inq", cliente: "cli" }, "https://mesa.example"]);
  assert.deepEqual(pendientesDeConfiguracion(c), []);
});

test("sin lo que dice la API, la configuración es la de su archivo: los flujos, y sin máquina del tiempo", () => {
  const c = conApi(conServidor(produccion, undefined, "https://ejemplo.github.io"));
  assert.deepEqual([c, c.flujos.tiempo], [produccion, undefined]);
});
