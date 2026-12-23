// «Reportar un problema»: arma un correo para quien atiende el sistema, con lo que la persona escribe y los datos técnicos de la
// pantalla (sistema, versión, sección, hora, navegador y último error). Nunca lleva una cuenta, un contacto ni una cifra que la persona
// no haya escrito. Pregunta lo mismo que la mesa de servicio de ERA (plataforma/mesa-servicio), que lo sustituye cuando esté en servicio.
export const TIPOS = [["falla", "Algo falla"], ["solicitud", "Necesito un cambio"], ["duda", "Tengo una duda"], ["seguridad", "Vi algo de seguridad"]];
export const AFECTA = [["alto", "A todos o a varias personas"], ["medio", "A una persona o una función"], ["bajo", "Molesta, pero se puede seguir"]];
export const CUANDO = [["alta", "Hoy"], ["media", "Esta semana"], ["baja", "Puede esperar"]];
const texto = (opciones, clave) => (opciones.find(([k]) => k === clave) || [])[1] || "";

export const FALTA = {
  quePaso: "Cuenta qué pasó, aunque sea en una frase.", queHacia: "Di qué estabas haciendo cuando pasó.",
  afecta: "Elige a quién afecta.", cuando: "Elige para cuándo hace falta."
};
export const faltantes = v => Object.keys(FALTA).filter(k => !String(v[k] || "").trim());

// El asunto es la primera frase de «¿Qué pasó?»: no se pide otro dato
export function tituloDe(quePaso) {
  const frase = String(quePaso).trim().split(/\n|(?<=[.!?])\s/)[0].trim().replace(/[.]$/, "");
  return frase.length <= 80 ? frase : `${frase.slice(0, 79).replace(/\s+\S*$/, "")}…`;
}

// contexto: { version, ambiente, seccion, hora, error, navegador }
export function datosTecnicos(c) {
  return [["Sistema", `Comercial, versión ${c.version}${c.ambiente === "produccion" ? "" : ` (${c.ambiente})`}`], ["Sección", c.seccion], ["Hora", c.hora], ["Último error", c.error || "Ninguno"], ["Navegador", c.navegador]].filter(([, v]) => v);
}
export function componer(v, contexto) {
  const limpio = k => String(v[k] || "").trim();
  return {
    asunto: `Sistema comercial: ${texto(TIPOS, v.tipo).toLowerCase()}. ${tituloDe(v.quePaso)}`,
    cuerpo: ["¿Qué pasó?", limpio("quePaso"), "", "¿Qué estaba haciendo?", limpio("queHacia"), "",
      `A quién afecta: ${texto(AFECTA, v.afecta)}`, `Para cuándo hace falta: ${texto(CUANDO, v.cuando)}`, "",
      ...datosTecnicos(contexto).map(([k, d]) => `${k}: ${d}`)].join("\n")
  };
}

// Windows no abre un enlace de correo de más de 2,048 caracteres, y no avisa. Si el reporte no cabe, el correo dice que se pegue completo
export const LIMITE_ENLACE = 1900;
export const PEGAR = "El reporte completo ya está copiado: pégalo aquí.";
export function enlaceCorreo(para, { asunto, cuerpo }) {
  const armar = c => `mailto:${encodeURIComponent(para || "").replace(/%40/g, "@")}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(c.replace(/\n/g, "\r\n"))}`;
  const completo = armar(cuerpo);
  return completo.length <= LIMITE_ENLACE ? { enlace: completo, cabe: true } : { enlace: armar(PEGAR), cabe: false };
}
