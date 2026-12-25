// Datos INVENTADOS para el modo de demostración y las pruebas. Ningún nombre, correo, teléfono
// ni empresa sale del pipeline real: las empresas son combinaciones ficticias, las personas se
// apellidan «Prueba», «Muestra», «Ensayo» o «Simulado», los correos usan example.com
// (dominio reservado para ejemplos) y los teléfonos usan la serie 0100. El generador es
// determinista (semilla fija) y las fechas se calculan desde el día en que se abre la página.

export const USUARIOS_DEMO = [
  { id: 11, oid: "demo-oid-registra", nombre: "Registra de demostración", correo: "registra@example.com", roles: ["Registra"] },
  { id: 16, oid: "demo-oid-registra-2", nombre: "Segundo registro de demostración", correo: "registra.dos@example.com", roles: ["Registra"] },
  { id: 14, oid: "demo-oid-consulta", nombre: "Consulta de demostración", correo: "consulta@example.com", roles: ["Consulta"] },
  { id: 12, oid: "demo-oid-consulta-2", nombre: "Segunda consulta de demostración", correo: "consulta.dos@example.com", roles: ["Consulta"] },
  { id: 15, oid: "demo-oid-administra", nombre: "Administración de demostración", correo: "administra@example.com", roles: ["Administra"] },
  { id: 18, oid: "demo-oid-sin-rol", nombre: "Persona sin rol de demostración", correo: "sin.rol@example.com", roles: [] },
  // Dueño de la conexión de SharePoint de los flujos: no aparece en el selector de rol
  { id: 19, oid: "demo-oid-propietario-flujos", nombre: "Dueño de los flujos (demostración)", correo: "flujos@example.com", roles: ["Administra"], interno: true }
];

// Los servicios y su tipo de ingreso habitual salen de la carga inicial del esquema (CatalogoServicios)
export const SERVICIOS_DEMO = [
  ["Gestión y administración de siniestros de daños", "Mensual recurrente"],
  ["Gestión y administración de siniestros de vida", "Mensual recurrente"],
  ["Recuperación de siniestros de reaseguro", "Mensual recurrente"],
  ["Administración de siniestros como tercero dentro del cliente", "Mensual recurrente"],
  ["Saldos de más de 360 días", null],
  ["Ajuste de escritorio", "Una sola vez"],
  ["Ajuste en sitio", "Una sola vez"],
  ["Cartera en liquidación", null],
  ["Recuperación", null]
];

// Generador pseudoaleatorio con semilla (mulberry32)
function generador(semilla) {
  let a = semilla >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const PRIMERA = ["Aseguradora", "Reaseguros", "Corredores", "Agencia Suscriptora", "Ajustes Técnicos", "Despacho Legal", "Logística", "Seguros", "Grupo Asegurador", "Consultores en Riesgo"];
const SEGUNDA = ["Altiplano", "Cordillera Ficticia", "Bahía Azul", "Meridiano Sur", "Golfo Sereno", "Sierra Clara", "Puerto Nuevo", "Valle Verde", "Horizonte Austral", "Laguna Quieta", "Cerro Alto", "Río Manso", "Mesa Larga", "Llanura Dorada", "Faro del Norte"];
const NOMBRES = ["Mariana", "Jorge", "Lucía", "Tomás", "Renata", "Iván", "Sofía", "Andrés", "Valeria", "Emilio", "Paula", "Gael", "Camila", "Rodrigo", "Elena", "Martín"];
const APELLIDOS = ["Prueba", "Muestra", "Ensayo", "Simulado"];
const PUESTOS = ["Dirección de siniestros", "Gerencia de reaseguro", "Subdirección técnica", "Coordinación de operaciones", "Dirección general", "Gerencia jurídica"];
const PAPELES = ["Decide", "Influye", "Usa", "Impulsa", "Por definir"];
const PASOS = ["Enviar presentación de servicios", "Agendar reunión de seguimiento", "Llamar para confirmar el alcance", "Enviar propuesta revisada", "Revisar contrato con el área jurídica", "Confirmar honorarios", "Presentar caso de éxito"];
const TIPOS_ACT = ["Reunión presencial", "Videollamada", "Llamada", "Correo", "Comida o evento", "WhatsApp"];
const RESULTADOS = ["Interés en el servicio; pidió propuesta", "Sin respuesta todavía", "Revisan presupuesto del próximo año", "Pidieron referencias de clientes", "Acordamos reunión con el área técnica"];
// Texto con código para la prueba de seguridad: debe mostrarse tal cual, nunca ejecutarse. Sólo aparece con «?codigo=1» en la dirección: a quien
// ve la demostración no le dice nada
export const TEXTO_CON_CODIGO = '<img src=x onerror="window.__inyeccion=1"><script>window.__inyeccion=1</script>';
const CON_CODIGO = new URLSearchParams(globalThis.location?.search || "").get("codigo") === "1";

const ETAPAS_DEMO = [
  ["Identificado", 12], ["Primer contacto", 6], ["Reunión agendada", 5], ["Reunión realizada", 5],
  ["Propuesta enviada", 6], ["Negociación", 4], ["Cerrado ganado", 3], ["Cerrado perdido", 4]
];

// Devuelve el plan de carga: usuarios, catálogos y una secuencia de operaciones (crear,
// actualizar) que el servidor simulado ejecuta con la identidad de cada persona, de
// modo que versiones, «Creado por» y validaciones salen del mismo camino que en la página.
export function planDeCarga(hoyDia, catalogoEtapas) {
  const azar = generador(20261130);
  const elegir = arr => arr[Math.floor(azar() * arr.length)];
  const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
  const iso = d => new Date(d * 864e5).toISOString().slice(0, 10);
  const marca = (d, h = 10) => new Date(d * 864e5 + h * 36e5).toISOString().replace(".000", "");
  const ops = [];
  const R1 = 11, R2 = 16;
  const prob = Object.fromEntries(catalogoEtapas.map(e => [e.Etapa, e]));

  // Cuentas
  const paises = ["México", "México", "México", "Colombia", "Colombia", "Costa Rica", "Argentina", "Estados Unidos"];
  const tipos = ["Reaseguradora", "Broker de reaseguro", "Broker", "Aseguradora", "Agencia suscriptora", "Ajustador", "Despacho de abogados", "Control portuario o ajustador", "Soluciones logísticas"];
  const cuentas = [];
  const usados = new Set();
  for (let i = 0; i < 30; i++) {
    let nombre;
    do { nombre = `${elegir(PRIMERA)} ${elegir(SEGUNDA)}`; } while (usados.has(nombre));
    usados.add(nombre);
    const relacion = i < 8 ? "Cliente" : i < 26 ? "Prospecto" : "Aliado";
    const campos = {
      Title: nombre, Pais: elegir(paises), TipoCuenta: elegir(tipos), Relacion: relacion, DentroGrupo: azar() < 0.2 ? "Dentro" : "Fuera",
      ResponsableCuenta: azar() < 0.6 ? R1 : R2, Origen: relacion === "Cliente" ? "Cliente actual" : elegir(["Evento", "Referencia", "Lista pública", "Otro"]),
      SitioWeb: null, Notas: CON_CODIGO && i === 3 ? TEXTO_CON_CODIGO : null
    };
    cuentas.push({ ref: `cu${i}`, campos, autor: campos.ResponsableCuenta });
    // Algunos registros llegan como de la migración del libro, con «Completar datos» en Sí y sin lo que el libro no traía: a dos cuentas les falta
    // quién las lleva y a otra, su país y su tipo
    const como = campos.ResponsableCuenta;
    if (i % 11 === 5) { campos.CompletarDatos = true; if (i < 26) campos.ResponsableCuenta = null; else campos.Pais = campos.TipoCuenta = null; }
    ops.push({ op: "crear", lista: "Cuentas", ref: `cu${i}`, como, campos, cuando: marca(hoyDia - entre(60, 120)) });
  }

  // Contactos
  const contactos = [];
  let nc = 0;
  for (const [i, c] of cuentas.entries()) {
    const n = i < 10 ? 2 : i < 26 ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const nombre = `${NOMBRES[nc % NOMBRES.length]} ${APELLIDOS[Math.floor(nc / NOMBRES.length) % APELLIDOS.length]}`;
      const campos = {
        Title: nombre, Cuenta: { ref: c.ref }, Puesto: elegir(PUESTOS), PapelDecision: elegir(PAPELES),
        Correo: `${nombre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(" ", ".")}${nc}@example.com`,
        Telefono: `+52 55 0100 ${String(1000 + nc).padStart(4, "0")}`, OrigenDato: "Dato inventado para la demostración", Activo: true
      };
      if (CON_CODIGO && nc === 1) campos.Puesto = TEXTO_CON_CODIGO;
      contactos.push({ ref: `co${nc}`, cuenta: c.ref });
      ops.push({ op: "crear", lista: "Contactos", ref: `co${nc}`, como: c.autor, campos, cuando: marca(hoyDia - entre(50, 90)) });
      nc++;
    }
  }

  // Oportunidades
  const oportunidades = [];
  let no = 0;
  for (const [etapa, n] of ETAPAS_DEMO) {
    for (let k = 0; k < n; k++) {
      const c = cuentas[(no * 7 + 3) % 26];
      const tipo = elegir(["Mensual recurrente", "Mensual recurrente", "Una sola vez", "Porcentaje de lo recuperado"]);
      const conMonto = ["Propuesta enviada", "Negociación", "Cerrado ganado"].includes(etapa) || azar() < 0.45;
      const monto = conMonto ? (tipo === "Mensual recurrente" ? entre(5, 60) * 1000 : entre(20, 150) * 1000) : null;
      const abierta = prob[etapa]?.EsAbierta;
      const contacto = contactos.find(x => x.cuenta === c.ref);
      const sv = entre(0, SERVICIOS_DEMO.length - 1);
      const campos = {
        Title: `${SERVICIOS_DEMO[sv][0]} para ${c.campos.Title}`, Cuenta: { ref: c.ref }, ContactoPrincipal: contacto ? { ref: contacto.ref } : null,
        Servicio: { ref: `sv${sv}` }, Etapa: etapa, FechaEntradaEtapa: iso(hoyDia - entre(3, 40)),
        Responsable: no % 3 === 0 ? R2 : R1, Prioridad: elegir(["Alta", "Media", "Baja", null]),
        TipoIngreso: monto != null ? tipo : (azar() < 0.5 ? tipo : null), Moneda: "Dólares", HonorarioEsperado: monto,
        FechaEsperadaCierre: monto != null ? iso(hoyDia + entre(15, 120)) : null,
        ProximoPaso: abierta ? elegir(PASOS) : null, FechaProximoPaso: abierta ? iso(hoyDia + entre(-20, 35)) : null,
        MotivoPerdida: etapa === "Cerrado perdido" ? elegir(["Precio", "Eligió a otro proveedor", "Lo hace internamente", "Sin presupuesto", "Sin respuesta", "No era el momento"]) : null,
        Competidor: etapa === "Cerrado perdido" && azar() < 0.5 ? "Proveedor inventado de la competencia" : null
      };
      if (CON_CODIGO && no === 2) campos.ProximoPaso = TEXTO_CON_CODIGO;
      if (no === 5) { campos.Moneda = "Euros"; campos.TipoIngreso = "Una sola vez"; campos.HonorarioEsperado = 40000; campos.FechaEsperadaCierre = iso(hoyDia + 60); }
      const autor = campos.Responsable;
      oportunidades.push({ ref: `op${no}`, etapa, autor, cuenta: c.ref, contacto: contacto?.ref || null, abierta });
      // Del libro llegaron sin próximo paso, sin fecha de cierre o, en dos casos, ya con todo: sólo falta confirmarlo
      if (no % 9 === 4) { campos.CompletarDatos = true; if (no === 4 || no === 22) campos.ProximoPaso = campos.FechaProximoPaso = null; if (no === 31) campos.FechaEsperadaCierre = null; }
      ops.push({ op: "crear", lista: "Oportunidades", ref: `op${no}`, como: autor, campos, cuando: marca(hoyDia - entre(20, 60)) });
      no++;
    }
  }

  // Actividades: una o varias por oportunidad abierta, con fechas recientes y antiguas
  let na = 0;
  for (const [i, o] of oportunidades.entries()) {
    if (!o.abierta || i % 6 === 5) continue;
    const n = 1 + (i % 3 === 0 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      // El resumen empieza con el tipo de la actividad y su resultado (N12 de la segunda auditoría)
      const tipo = elegir(TIPOS_ACT), resultado = elegir(RESULTADOS);
      const campos = {
        Title: `${tipo}: ${resultado.toLowerCase()}`, Cuenta: { ref: o.cuenta }, Oportunidad: { ref: o.ref },
        Contacto: o.contacto ? { ref: o.contacto } : null, Fecha: iso(hoyDia - (i % 4 === 0 ? entre(31, 50) : i % 4 === 1 ? entre(16, 30) : entre(0, 15))),
        TipoActividad: tipo, Resultado: resultado, SiguientePasoAcordado: elegir(PASOS), Responsable: o.autor
      };
      ops.push({ op: "crear", lista: "Actividades", ref: `ac${na}`, como: o.autor, campos, cuando: marca(hoyDia - entre(1, 15)) });
      na++;
    }
  }

  // Actividades registradas sólo con la cuenta, sin oportunidad (versión 1.4.0, C-03): cuentan como seguimiento de
  // todas las oportunidades abiertas de esa cuenta. Fechas y textos fijos (sin el generador) para no mover el
  // resto de los datos inventados
  const cuentasConAbiertas = [...new Set(oportunidades.filter(o => o.abierta).map(o => o.cuenta))];
  const cuentasConActividad = [0, 3, 6, 9].map(k => cuentasConAbiertas[k % cuentasConAbiertas.length]);
  // Dos oportunidades abiertas sin actividades (ni propias ni de su cuenta) entraron a su etapa hace más de 30 días:
  // quedan en rojo con el semáforo de seguimiento propio
  oportunidades.filter((o, i) => o.abierta && i % 6 === 5 && !cuentasConActividad.includes(o.cuenta)).slice(0, 2).forEach((o, j) =>
    ops.push({ op: "actualizar", lista: "Oportunidades", ref: o.ref, como: o.autor, campos: { FechaEntradaEtapa: iso(hoyDia - (j ? 33 : 48)) }, cuando: marca(hoyDia - 3, 12) }));
  [[0, 2, "Llamada"], [3, 9, "Correo"], [6, 22, "Reunión presencial"], [9, 45, "Videollamada"]].forEach(([k, hace, tipo], j) => {
    const ref = cuentasConAbiertas[k % cuentasConAbiertas.length], cu = cuentas.find(c => c.ref === ref), contacto = contactos.find(x => x.cuenta === ref);
    if (!cu || !contacto) return;
    const campos = {
      Title: `${tipo}: seguimiento general de la cuenta`, Cuenta: { ref }, Oportunidad: null, Contacto: { ref: contacto.ref },
      Fecha: iso(hoyDia - hace), TipoActividad: tipo, Resultado: "Revisamos el estado de la relación comercial", SiguientePasoAcordado: PASOS[j % PASOS.length], Responsable: cu.autor
    };
    ops.push({ op: "crear", lista: "Actividades", ref: `acc${j}`, como: cu.autor, campos, cuando: marca(hoyDia - hace) });
  });
  // Una oportunidad de un aliado (relación «Aliado»), para que el tercer grupo del pipeline no quede siempre vacío
  const aliado = cuentas.find(c => c.campos.Relacion === "Aliado");
  if (aliado) ops.push({ op: "crear", lista: "Oportunidades", ref: "opAliado", como: R1, cuando: marca(hoyDia - 5), campos: {
    Title: `${SERVICIOS_DEMO[6][0]} para ${aliado.campos.Title}`, Cuenta: { ref: aliado.ref }, ContactoPrincipal: null, Servicio: { ref: "sv6" }, Etapa: "Primer contacto",
    FechaEntradaEtapa: iso(hoyDia - 1), Responsable: R1, Prioridad: "Media", TipoIngreso: null, Moneda: "Dólares", HonorarioEsperado: null, FechaEsperadaCierre: null,
    ProximoPaso: PASOS[0], FechaProximoPaso: iso(hoyDia + 10), MotivoPerdida: null, Competidor: null
  } });

  // Contratos de la cartera
  const planContratos = [
    ["Mensual recurrente", 120000, "Vigente", 140], ["Mensual recurrente", 50000, "Vigente", 140], ["Mensual recurrente", 35000, "Vigente", 25],
    ["Mensual recurrente", 22500, "Vigente", 25], ["Mensual recurrente", 7500, "Vigente", 52], ["Una sola vez", 60000, "Vigente", 75],
    ["Una sola vez", 50000, "Vigente", 200], ["Porcentaje de lo recuperado", 45000, "En renovación", -5], ["Mensual recurrente", 15000, "Terminado", -40],
    ["Mensual recurrente", 9000, "Vigente", 330]
  ];
  planContratos.forEach(([tipo, honorario, estado, dias], k) => {
    const c = cuentas[k % 8];
    const campos = {
      Title: `Contrato de ${SERVICIOS_DEMO[k % SERVICIOS_DEMO.length][0].toLowerCase()} con ${c.campos.Title}`, Cuenta: { ref: c.ref }, Servicio: { ref: `sv${k % SERVICIOS_DEMO.length}` },
      TipoIngreso: tipo, Moneda: "Dólares", Honorario: honorario, FechaInicio: iso(hoyDia - 300 + k), FechaVencimiento: iso(hoyDia + dias),
      RenovacionAutomatica: k % 2 === 0, EstadoContrato: estado, SaludServicio: k === 3 ? "Atención" : k === 7 ? "En riesgo" : "Sin riesgo conocido",
      MotivoSalud: k === 7 ? "Retraso en la revisión del contrato" : null, ResponsableCuenta: c.autor
    };
    if (k === 2) campos.CompletarDatos = true;
    ops.push({ op: "crear", lista: "Contratos", ref: `ct${k}`, como: c.autor, campos, cuando: marca(hoyDia - entre(90, 200)) });
  });

  // Algunas oportunidades se actualizaron después de crearse (versión 2.0), como en la operación diaria
  oportunidades.forEach((o, i) => {
    if (i % 7 === 3) ops.push({ op: "actualizar", lista: "Oportunidades", ref: o.ref, como: o.autor, campos: { Prioridad: "Alta" }, cuando: marca(hoyDia - 2, 16) });
  });

  return { usuarios: USUARIOS_DEMO, servicios: SERVICIOS_DEMO, ops };
}
