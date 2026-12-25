// Sólo para las pruebas: los datos inventados de la demostración con otros conteos. Se agrega al final de src/simulado/datos_sinteticos.js al servirlo, con su
// planDeCarga renombrada a «planOriginal» y CONTEOS puesto por la prueba. Con 9 contratos, 65 oportunidades abiertas, 27 sin monto y 53 en la primera etapa tiene la
// forma del sistema real cuando empieza: casi todo está en «Identificado» y a muchas les falta el monto o la fecha. Los nombres y los importes son inventados.
const OTRAS_ETAPAS = ["Primer contacto", "Primer contacto", "Primer contacto", "Primer contacto", "Reunión agendada", "Reunión agendada", "Reunión agendada", "Reunión realizada", "Reunión realizada", "Propuesta enviada", "Propuesta enviada", "Negociación"];
const CONTRATOS_DE_PRUEBA = [[80000, 250], [45000, 97], [30000, 356], [20000, 172], [15000, 38], [10000, 285], [8000, 147], [60000, 64, "Una sola vez"], [45000, -26, "Una sola vez"]];
export function planDeCarga(hoy, etapas) {
  const plan = planOriginal(hoy, etapas), iso = d => new Date((hoy + d) * 864e5).toISOString().slice(0, 10), cuando = `${iso(-20)}T16:00:00Z`, de = lista => plan.ops.filter(o => o.op === "crear" && o.lista === lista);
  const cuentas = de("Cuentas"), contactos = de("Contactos"), nombre = c => c.campos.Title, agregar = (lista, ref, como, campos) => plan.ops.push({ op: "crear", lista, ref, como, campos, cuando });
  plan.ops = [...cuentas, ...contactos];
  for (let i = 0; i < CONTEOS.abiertas; i++) {
    const c = cuentas[(i * 7 + 3) % cuentas.length], etapa = i < CONTEOS.primera ? "Identificado" : OTRAS_ETAPAS[(i - CONTEOS.primera) % OTRAS_ETAPAS.length], sin = i < CONTEOS.sinMonto, unaVez = i % 5 === 2, quien = i % 3 ? 11 : 16;
    agregar("Oportunidades", `p${i}`, quien, { Title: `Servicio inventado ${i + 1} para ${nombre(c)}`, Cuenta: { ref: c.ref }, Servicio: { ref: `sv${i % 9}` }, Etapa: etapa, FechaEntradaEtapa: iso(-20 - (i % 15)), Responsable: quien, Moneda: "Dólares",
      TipoIngreso: sin ? null : unaVez ? "Una sola vez" : "Mensual recurrente", HonorarioEsperado: sin ? null : (unaVez ? 40 : 4) * 1000 * (1 + (i % 9)), FechaEsperadaCierre: !sin && (etapa !== "Identificado" || i % 4) ? iso(20 + ((i * 11) % 200)) : null,
      ProximoPaso: ["Buscar al contacto", "Agendar una reunión", "Enviar presentación de servicios"][i % 3], FechaProximoPaso: iso(i < 9 ? -2 - i * 2 : i < 15 ? i - 9 : 8 + ((i * 5) % 80)) });
  }
  CONTRATOS_DE_PRUEBA.slice(0, CONTEOS.contratos).forEach(([honorario, dias, tipo = "Mensual recurrente"], i) => agregar("Contratos", `k${i}`, 11, { Title: `Contrato inventado ${i + 1}`, Cuenta: { ref: cuentas[i % 8].ref }, TipoIngreso: tipo, Moneda: "Dólares", Honorario: honorario, FechaInicio: iso(dias - 365), FechaVencimiento: iso(dias), EstadoContrato: "Vigente", ResponsableCuenta: i % 3 ? 11 : 16 }));
  return plan;
}
