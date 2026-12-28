// Elige la configuración del ambiente. El ambiente lo fija config/ambiente.js: en GitHub Pages lo escribe el despliegue; cuando la
// página la sirve la API (comercial/backend/app/pagina.py), lo arma ella. Nada de lo que hay aquí es secreto.
import * as publicado from "./ambiente.js";
import demo from "./config.demo.js";
import prueba from "./config.prueba.js";
import produccion from "./config.produccion.js";
import local from "./config.equipo.js";

// «local»: la API en Docker en el equipo con personas simuladas por rol (comercial/pruebas_locales/arrancar.py)
const AMBIENTES = { demo, prueba, produccion, local };

// Interruptor de la API del sistema comercial (comercial/backend, Azure Container Apps detrás de Front Door).
// Apagado en los archivos: la página de GitHub Pages sigue con los flujos de Power Automate. Con «api.usar» en true,
// el mismo cliente (src/flujos.js) llama a la API con el mismo contrato (flujos/CONTRATO.md) y pide el token para el
// permiso de la API («api.alcances») en lugar del de Power Automate.
const RUTAS_API = {
  RC_Guardar: "/api/v1/guardar",
  RC_Consultar: "/api/v1/consultar",
  RC_ConsultarContactos: "/api/v1/consultar-contactos",
  RC_RegistrarDescarga: "/api/v1/registrar-descarga"
};
// Días con cambios y pasos de la máquina del tiempo (contrato 1.7, sección 5 bis). Van aparte de «urls» porque no son flujos: los de Power
// Automate no guardan historia que se pueda consultar, y sin estas direcciones la página no ofrece ver otro día
const RUTAS_TIEMPO = { dias: "/api/v1/tiempo/dias", pasos: "/api/v1/tiempo/pasos" };

export function conApi(c) {
  if (!c.api?.usar) return c;
  const base = String(c.api.base || "").replace(/\/+$/, "");
  const conBase = rutas => Object.fromEntries(Object.entries(rutas).map(([nombre, ruta]) => [nombre, base + ruta]));
  return { ...c, flujos: { ...c.flujos, alcances: c.api.alcances, urls: conBase(RUTAS_API), tiempo: conBase(RUTAS_TIEMPO) } };
}

// La página que sirve la API usa esa API, en la dirección de la que salió, con el registro de Entra ID y la mesa que ella dice
export function conServidor(c, servidor, origen) {
  if (!servidor) return c;
  const { inquilino, cliente, alcances, mesaUrl } = servidor;
  return { ...c, mesaUrl, entra: { ...c.entra, inquilino, cliente }, api: { usar: true, base: origen, alcances } };
}

export function configuracion() {
  const c = AMBIENTES[publicado.AMBIENTE];
  if (!c) throw new Error(`El ambiente «${publicado.AMBIENTE}» no existe en config/config.js.`);
  return conApi(conServidor(c, publicado.SERVIDOR, globalThis.location?.origin));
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
  if (c.api?.usar) for (const a of c.api.alcances || []) revisar("api.alcances", a);
  return faltan;
}
