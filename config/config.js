// Elige la configuración del ambiente. El ambiente lo fija config/ambiente.js (lo escribe el
// despliegue). Nada de lo que hay aquí es secreto.
import { AMBIENTE } from "./ambiente.js";
import demo from "./config.demo.js";
import prueba from "./config.prueba.js";
import produccion from "./config.produccion.js";

const AMBIENTES = { demo, prueba, produccion };

export function configuracion() {
  const c = AMBIENTES[AMBIENTE];
  if (!c) throw new Error(`El ambiente «${AMBIENTE}» no existe en config/config.js.`);
  return c;
}

// Devuelve los valores que siguen con el texto de ejemplo «<…>»: si hay alguno, la página
// muestra «Configuración incompleta» en lugar de intentar iniciar sesión.
export function pendientesDeConfiguracion(c) {
  if (c.modo !== "sharepoint") return [];
  const faltan = [];
  const revisar = (ruta, v) => { if (typeof v === "string" && /<[^>]+>/.test(v)) faltan.push(ruta); };
  revisar("entra.inquilino", c.entra.inquilino);
  revisar("entra.cliente", c.entra.cliente);
  for (const [k, v] of Object.entries(c.flujos.urls || {})) revisar(`flujos.urls.${k}`, v);
  return faltan;
}
