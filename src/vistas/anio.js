// El año por delante, la figura de Comercial (casaFiguras.anio, en vendor/diseno/figuras.js). Arriba, cada contrato activo dura hasta que vence y su grueso es lo
// que vale al año; abajo cuelga lo que puede entrar, desde el mes en que se espera cerrar. Si casi todo va empezando, abajo va un cuadro por oportunidad, junto a los
// de su etapa. Aquí sólo se arma lo que la figura dice, con las reglas del modelo: no calcula nada por su cuenta. Va en el tablero, donde cada mes trae lo suyo, y en
// el formulario, donde lo que se escribe se dibuja con su contorno antes de guardar.
import { h, $, boton, liga, seccion } from "../dom.js";

const A_LA_VISTA = 10; // renglones de una lista antes de «Ver las…»

export function crearAnio(ctx) {
  const { S, M, Fm } = ctx, mil = Fm.milesEnteros, casa = () => globalThis.casaFiguras?.anio && globalThis.casaFiguras;
  const metaMiles = () => ctx.config?.tablero?.metaAnualMilesDolares ?? null;
  const t = (hoy, antes) => (S.D.pasado ? antes : hoy), miles = v => v / 1000, suma = (L, k) => L.reduce((s, x) => s + x[k], 0);
  const pct = (v, m) => `${Math.round((v / m) * 100)} %`, clave = (lista, id) => (id == null ? "nueva" : Fm.identificador(lista, id));
  const deContratos = L => Fm.plural(L.length, "contrato", "contratos"), deOportunidades = L => Fm.plural(L.length, "oportunidad", "oportunidades");
  const LEJOS = "9999-12-31"; // un contrato sin vencimiento llega hasta la orilla derecha
  const mesLargo = x => `${Fm.MESES[x.mes][0].toUpperCase()}${Fm.MESES[x.mes].slice(1)} de ${x.anio}`;
  // Lo que cae antes o después de los doce meses se llama igual en la figura, en su globo y en el título de su lista
  const nombreDe = (x, A) => ({ antes: `Antes de ${mesLargo(A.meses[0]).toLowerCase()}`, despues: `Después de ${mesLargo(A.meses.at(-1)).toLowerCase()}`, "sin-fecha": "Sin fecha esperada", "sin-monto": "Sin monto", "sin-sumar": "Sin sumar en dólares" })[x.clave] || mesLargo(x);

  /* ---------- Lo que se dice de un mes o de una orilla ---------- */
  const vencen = (L, valor, que) => (que === "antes" ? (L.length ? `Vencieron ${mil(valor)} en ${deContratos(L)}` : "Ningún contrato venció antes")
    : que === "despues" ? (L.length ? `${t("Siguen", "Seguían")} vigentes ${mil(valor)} en ${deContratos(L)}` : `Ningún contrato ${t("dura", "duraba")} más`)
      : L.length ? `${t("Vencen", "Vencían")} ${mil(valor)} en ${deContratos(L)}` : `No ${t("vence", "vencía")} ningún contrato`);
  const entran = (L, valor, que, sin) => {
    const mas = sin ? ` y ${Fm.numero(sin)} sin monto` : "", nada = que === "antes" ? "Ninguna oportunidad pasó de su fecha" : `No se ${t("espera", "esperaba")} cerrar ninguna oportunidad`;
    return !L.length ? (sin ? `${t("Se espera", "Se esperaba")} cerrar ${Fm.plural(sin, "oportunidad", "oportunidades")} sin monto` : nada) : `${que === "antes" ? "Debió" : t("Puede", "Podía")} entrar ${mil(valor)} en ${deOportunidades(L)}${mas}`;
  };

  /* ---------- Lo que recibe la figura ---------- */
  // boceto: lo que se está escribiendo, en lugar de lo que hoy dice ese registro. arriba: la cifra, si no es la del tablero. todo: con un filtro, también lo que
  // queda fuera, que conserva su lugar apagado: así se ve qué parte es del total. Las cifras y lo que dice cada mes son siempre de F. cuadros: abajo se cuentan por etapa
  function datos(F, { boceto = null, arriba = null, meta = null, todo = F, cuadros = false } = {}) {
    const A = M.anioPorDelante(F, S.corte), otro = lista => x => !(boceto && boceto.lista === lista && x.id === boceto.id), prob = o => S.D.etapas.find(e => e.Etapa === o.etapa)?.Probabilidad;
    // Se dibuja lo que tiene importe en la moneda del tablero y, en las oportunidades, fecha; lo demás se cuenta en «faltan»
    const dentro = new Set([...F.contratos, ...F.oportunidades]), vivos = L => L.filter(x => !x.apagado);
    const k = todo.contratos.filter(c => c.activo && c.enMoneda && c.anualizado > 0).filter(otro("Contratos")).map(c => ({ apagado: !dentro.has(c), id: c.id, cuenta: c.cuenta?.nombre || "(Sin cuenta)", anual: c.anualizado, vence: c.campos.FechaVencimiento || LEJOS, dias: c.diasAlVencimiento }));
    const o = todo.oportunidades.filter(x => x.abierta && x.enMoneda && x.ponderado > 0).filter(otro("Oportunidades")).map(x => ({ apagado: !dentro.has(x), id: x.id, cuenta: x.cuenta?.nombre || "(Sin cuenta)", anual: x.anualizado, ponderado: x.ponderado, cierre: x.campos.FechaEsperadaCierre || null, etapa: x.etapa, prob: prob(x) }));
    if (boceto?.lista === "Contratos") k.push({ ...boceto, boceto: true }); else if (boceto) o.push({ ...boceto, boceto: true });
    const va = suma(vivos(k), "anual"), entra = suma(vivos(o), "ponderado"), m = Number(meta) > 0 ? Number(meta) * 1000 : null, falta = m && m - va - entra, conFecha = o.filter(x => x.cierre);
    const lugar = f => { const c = f.slice(0, 7); return c < A.meses[0].clave ? "antes" : c > A.meses.at(-1).clave ? "despues" : c; };
    const dice = x => { const v = vivos(k).filter(c => lugar(c.vence) === x.clave), e = vivos(conFecha).filter(y => lugar(y.cierre) === x.clave), sin = x.porDefinir.filter(y => y.lista === "Oportunidades" && !(boceto && y.id === boceto.id)).length;
      return `${nombreDe(x, A)}\n${vencen(v, suma(v, "anual"), x.clave)}\n${entran(e, suma(e, "ponderado"), x.clave, sin)}`; };
    const vence = c => (c.vence === LEJOS ? "Sin fecha de vencimiento" : c.dias < 0 ? `Venció hace ${Fm.plural(-c.dias, "día", "días")}` : `Vence el ${Fm.fecha(c.vence)}`);
    return {
      hoy: Fm.isoDeDia(S.corte), meta: m && miles(m), antes: dice(A.antes), despues: dice(A.despues), clave: arriba ? null : "Cada franja es un contrato: lo grueso es lo que vale al año y lo largo, hasta cuándo dura.",
      textoMeta: m && `Meta de ${new Date(S.hoy * 864e5).getUTCFullYear()}: ${mil(m)} miles de dólares al año. Con lo que ${t("puede", "podía")} entrar ${falta > 0 ? `${t("faltarían", "faltaban")} ${mil(falta)}` : `se ${t("alcanza", "alcanzaba")}`}`,
      meses: A.meses.map(x => ({ clave: x.clave, nombre: Fm.MESES[x.mes], largo: mesLargo(x), dice: dice(x) })),
      contratos: k.map(c => ({ clave: clave("Contratos", c.id), nombre: c.cuenta, valor: miles(c.anual), hasta: c.vence, tarde: c.dias < 0, boceto: c.boceto, apagado: c.apagado, dice: `${c.cuenta}\n${mil(c.anual)} al año\n${vence(c)}` })),
      entradas: conFecha.map(x => ({ clave: clave("Oportunidades", x.id), nombre: x.cuenta, valor: miles(x.ponderado), desde: x.cierre, boceto: x.boceto, apagado: x.apagado, dice: `${x.cuenta}\n${t("Puede", "Podía")} entrar ${Fm.milesElemento(x.ponderado)} de ${mil(x.anual)} al año\n${x.etapa}, ${Fm.porcentaje(x.prob)}\n${cierra(x.cierre)}` })),
      faltan: arriba ? null : faltan(A, vivos(k).length, vivos(conFecha).length), ...cifras(F, { va, entra, m, hay: vivos(k).length, arriba, cuadros })
    };
  }
  /* La cifra dice lo que sí hay: un cero no diría nada. Sin contratos que dibujar, su lugar es de lo que puede entrar y abajo va cuántas oportunidades son; sin nada,
     sólo queda el aviso. Con un filtro, todo esto es de lo filtrado */
  const cuantas = n => (n ? { nombre: n === 1 ? "oportunidad abierta" : "oportunidades abiertas", texto: Fm.numero(n), dice: `${Fm.plural(n, "oportunidad abierta", "oportunidades abiertas")}. Ver cuáles`, alPulsar: () => ctx.abrirCifra("abiertas") } : { nombre: "Ninguna oportunidad abierta", texto: "" });
  function cifras(F, { va, entra, m, hay, arriba, cuadros }) {
    const PUEDE = t("Puede entrar", "Podía entrar"), n = F.oportunidades.filter(x => x.abierta).length, activos = F.contratos.some(c => c.activo), filtra = !arriba && M.hayFiltros(S.filtros), con = filtra ? " con estos filtros" : "";
    const una = (nombre, v, de, unidad = "") => ({ nombre: m ? nombre : nombre + unidad, texto: m ? pct(v, m) : mil(v), dice: `${nombre}: ${m ? `${Fm.porcentaje(v / m)} de la meta, ` : ""}${mil(v)} miles de dólares al año. Ver cómo se forma`, alPulsar: arriba ? null : () => ctx.abrirCifra(de) });
    const ninguno = filtra ? "Ningún contrato activo" : `No ${t("hay", "había")} contratos activos`, UNIDAD = ", en miles de dólares al año";
    const aviso = hay ? null : filtra && !F.contratos.length && !F.oportunidades.length ? "Ningún contrato ni oportunidad con estos filtros" : activos ? `Ningún contrato activo${filtra ? " de esta selección" : ""} ${t("tiene", "tenía")} su monto en dólares` : `${ninguno}${n || arriba ? "" : filtra ? " ni oportunidad abierta" : " ni oportunidades abiertas"}${con}`;
    if (arriba) return { aviso, arriba, abajo: entra ? una(PUEDE, entra) : null };
    // Con los cuadros no se ve de cuántas sale: se dice, y también se abre
    const de = cuadros ? { de: { texto: Fm.plural(n, "oportunidad", "oportunidades"), dice: cuantas(n).dice, alPulsar: cuantas(n).alPulsar } } : null;
    if (hay) return { aviso, arriba: una("Asegurado", va, "anualizada", UNIDAD), abajo: entra ? { ...una(PUEDE, entra, "ponderado"), ...de } : cuantas(n) };
    return { aviso, arriba: entra ? una(PUEDE, entra, "ponderado", UNIDAD) : n && !cuadros ? { ...cuantas(n), nombre: n === 1 ? "Oportunidad abierta" : "Oportunidades abiertas" } : null, abajo: entra || (cuadros && n) ? cuantas(n) : null };
  }
  const cierra = f => `${Fm.dia(f) < S.corte ? "Se esperaba cerrar el" : "Cierre esperado:"} ${Fm.fecha(f)}`;

  /* Lo que no se puede dibujar no desaparece: cuántos se dibujan, cuántos no y por qué. Cada uno cuenta una vez, así que lo dibujado más lo que falta es el total */
  function faltan(A, contratos, oportunidades) {
    const G = [A.sinMonto, A.sinFecha, A.sinSumar].filter(g => g.contratos.length + g.oportunidades.length), kFuera = G.reduce((n, g) => n + g.contratos.length, 0), oFuera = G.reduce((n, g) => n + g.oportunidades.length, 0);
    if (!G.length) return null;
    // Si sólo faltan oportunidades, lo dice la primera frase y basta el número
    const cuantos = g => (kFuera ? [g.contratos.length && deContratos(g.contratos), g.oportunidades.length && deOportunidades(g.oportunidades)].filter(Boolean).join(" y ") : Fm.numero(g.oportunidades.length));
    const dibuja = [kFuera ? `${Fm.numero(contratos)} de ${Fm.plural(contratos + kFuera, "contrato", "contratos")}` : "", oFuera ? `${Fm.numero(oportunidades)} de ${Fm.plural(oportunidades + oFuera, "oportunidad", "oportunidades")}` : ""].filter(Boolean).join(" y ");
    return { dice: `${contratos * !!kFuera + oportunidades * !!oFuera === 1 ? "Se dibuja" : "Se dibujan"} ${dibuja}`, grupos: G.map(g => { const una = g.contratos.length + g.oportunidades.length === 1, no = `no ${una ? "tiene" : "tienen"}`;
      return { clave: g.clave, texto: g === A.sinMonto ? `${cuantos(g)} ${no} monto` : g === A.sinFecha ? `${cuantos(g)}, por ${mil(g.potencial)}, ${no} fecha` : `${cuantos(g)} no ${una ? "suma" : "suman"} en dólares` }; }) };
  }
  /* Casi todo va empezando: en dinero no se vería, así que abajo va un cuadro por oportunidad, junto a los de su etapa. Lo lleno llega a la probabilidad de la etapa;
     lo que no tiene monto sólo lleva su contorno. Aquí se dibujan todas: lo que les falta se dice sin restarlas */
  function porEtapa(F, A) {
    const L = F.oportunidades.filter(x => x.abierta), dentro = new Set(L), todas = S.D.oportunidades.filter(x => x.abierta), falta = [[A.sinMonto, "sin monto"], [A.sinFecha, "sin fecha"], [A.sinSumar, "sin sumar en dólares"]].filter(([g]) => g.oportunidades.length);
    return {
      faltan: falta.length ? { grupos: falta.map(([g, que]) => ({ clave: g.clave, texto: `${Fm.numero(g.oportunidades.length)} ${que}` })) } : null,
      etapas: S.D.etapas.map(e => ({ clave: e.Etapa, nombre: e.Etapa, piezas: todas.filter(x => x.etapa === e.Etapa).sort((a, b) => (b.anualizado ?? -1) - (a.anualizado ?? -1) || a.id - b.id).map(x => ({ clave: clave("Oportunidades", x.id), apagado: !dentro.has(x), sin: x.anualizado == null, desde: x.campos.FechaEsperadaCierre || null, lleno: e.Probabilidad ?? 0,
        dice: `${x.cuenta?.nombre || "(Sin cuenta)"}\n${x.anualizado == null ? "Sin monto todavía" : `${t("Puede", "Podía")} entrar ${Fm.milesElemento(x.ponderado ?? 0)} de ${mil(x.anualizado)} al año${x.enMoneda ? "" : `, en ${x.moneda.toLowerCase()}`}`}\n${x.campos.FechaEsperadaCierre && Fm.dia(x.campos.FechaEsperadaCierre) < S.corte ? cierra(x.campos.FechaEsperadaCierre) : ctx.hoy.paso(x)}` })) })).filter(e => e.piezas.length)
    };
  }

  /* ---------- Tablero ---------- */
  // La figura es la misma mientras la página esté abierta: al filtrar o al leer otra vez cambia lo que dice, no se vuelve a hacer. elegido: un mes, una orilla, un
  // grupo que falta o una etapa; nulo, lo de hoy
  let figura = null, elegido = null, resalta = null, todo = false, ultimo = "";
  const lugares = A => [...A.meses, A.antes, A.despues, A.sinMonto, A.sinFecha, A.sinSumar], deEtapa = k => k?.startsWith("etapa:") ? k.slice(6) : null;
  function tablero(F) {
    if (!casa()) return null;
    // Con un filtro no se compara con la meta, que es de toda ERA, y su raya no se dibuja; su número va como escala, para que nada brinque
    const filtra = M.hayFiltros(S.filtros), A = M.anioPorDelante(F, S.corte), cuadros = M.casiTodoEmpieza(S.D.oportunidades, S.D.etapas), d = Object.assign(datos(F, { meta: filtra ? null : metaMiles(), todo: S.D, cuadros }), filtra ? { escala: metaMiles() } : null);
    if (cuadros) Object.assign(d, porEtapa(F, A));
    // Si dice lo mismo no se vuelve a dibujar: quien está en un mes con el teclado se queda en él. Lo que se acaba de guardar se ve llegar a su lugar
    const dice = JSON.stringify(d), recien = ctx.recien && clave(ctx.recien.lista, ctx.recien.id);
    ctx.recien = null;
    if (figura) { if (dice !== ultimo) figura.actualizar(d, recien); }
    else figura = Object.assign(casa().anio(d, { nombre: "Los próximos doce meses: hasta cuándo dura cada contrato y qué puede entrar", armar: "comercial", alAbrir: k => ctx.abrirOportunidad(Number(k.split("-")[1])),
      alElegirEtapa: k => elegir(elegido === `etapa:${k}` ? null : `etapa:${k}`), alElegir: (k, pieza) => { const otra = elegido === k && !pieza ? null : k; elegir(otra, pieza); } }), { id: "anio" });
    ultimo = dice;
    // Con otros filtros, u otro día, ese lugar puede ya no tener nada: se regresa a lo de hoy
    const lugar = lugares(A).find(x => x.clave === elegido), etapa = deEtapa(elegido);
    if (elegido && !(etapa ? cuadros && F.oportunidades.some(x => x.abierta && x.etapa === etapa) : lugar && (/^\d/.test(elegido) || lugar.contratos.length + lugar.oportunidades.length + lugar.porDefinir.length))) elegido = null;
    marcar();
    return figura;
  }
  const marcar = () => { figura.elegir(deEtapa(elegido) ? null : elegido); figura.elegirEtapa?.(deEtapa(elegido)); };
  function elegir(k, pieza = null) { elegido = k; resalta = pieza; todo = false; marcar(); return ctx.fundirZona(() => ctx.render(), "#tableroHoja"); }

  // Lo que se eligió en la figura, en lugar de lo de hoy
  function delMes(F) {
    const A = elegido && M.anioPorDelante(F, S.corte), etapa = deEtapa(elegido), x = A && !etapa && lugares(A).find(y => y.clave === elegido);
    return etapa ? porMover(etapa, F.oportunidades.filter(y => y.abierta && y.etapa === etapa)) : !x ? null : [A.sinMonto, A.sinFecha, A.sinSumar].includes(x) ? porMover(nombreDe(x, A), x.oportunidades, x) : deFecha(x, A);
  }
  const hoja = (titulo, nota, ...cuerpo) => h("div", { class: "casa-zona", id: "paraHoy" }, seccion("delMes", titulo, { nota, lado: liga("Volver a lo de hoy", () => elegir(null), { id: "btnVolverAlDia" }) }, ...cuerpo));

  // Un mes o una orilla: qué vence y qué se espera cerrar, de lo que vale más a lo que vale menos; lo que tiene su fecha ahí y todavía no tiene monto va al final
  function deFecha(x, A) {
    const por = (L, k) => L.slice().sort((a, b) => (b[k] ?? -1) - (a[k] ?? -1)), marca = (lista, y) => (clave(lista, y.id) === resalta ? "true" : null), sin = lista => x.porDefinir.filter(y => y.lista === lista);
    const importe = (v, como) => (v == null ? h("span", { class: "casa-t-3" }, "Sin monto") : como(v)), abre = (y, abrir) => h("button", { type: "button", class: "casa-abre", onclick: () => abrir(y.id) }, y.cuenta?.nombre || "(Sin cuenta)");
    const contratos = [...por(x.contratos, "anualizado"), ...sin("Contratos")].map(c => h("tr", { dataset: { id: c.id }, "aria-selected": marca("Contratos", c) }, h("td", {}, abre(c, ctx.abrirContrato), h("small", {}, ctx.hoy.importe(c))),
      h("td", { class: "casa-n" }, importe(c.anualizado, v => `${mil(v)} al año`), h("small", {}, c.campos.FechaVencimiento ? Fm.fechaCorta(c.campos.FechaVencimiento, S.corte) : "Sin vencimiento"), ctx.hoy.renovar(c))));
    const entradas = [...por(x.oportunidades, "ponderado"), ...sin("Oportunidades")].map(o => h("tr", { dataset: { id: o.id }, "aria-selected": marca("Oportunidades", o) }, h("td", {}, abre(o, ctx.abrirOportunidad), h("small", {}, o.anualizado == null ? o.etapa : `${o.etapa}, ${Fm.porcentaje(o.info?.Probabilidad)} de ${mil(o.anualizado)}`)),
      h("td", { class: "casa-n" }, importe(o.ponderado, Fm.milesElemento), h("small", {}, Fm.fechaCorta(o.campos.FechaEsperadaCierre, S.corte)))));
    const lado = (titulo, filas, id) => h("div", {}, h("h3", { class: "casa-h3" }, titulo), filas.length ? h("table", { class: "casa-tabla del-mes", id }, h("tbody", {}, filas)) : null);
    return hoja(nombreDe(x, A), x === A.antes && contratos.length + entradas.length ? "Ya pasó su fecha: hay que renovar el contrato o ponerle otra a la oportunidad" : null, h("div", { class: "casa-del-mes" },
      lado(vencen(x.contratos, x.asegurado, x.clave), contratos, "mesContratos"), lado(entran(x.oportunidades, x.potencial, x.clave, sin("Oportunidades").length), entradas, "mesOportunidades")));
  }

  // Lo que no se puede dibujar, o una etapa: primero lo que tiene su paso más próximo, con lo que le toca. A lo que le falta el monto o la fecha se le pone desde aquí
  function porMover(titulo, L, grupo = null) {
    const LE_FALTA = { "sin-monto": ["Poner el monto", "monto"], "sin-fecha": ["Poner la fecha", "cierre"] }[grupo?.clave], dia = y => Fm.dia(y.campos.FechaProximoPaso), orden = L.slice().sort((a, b) => (dia(a) ?? Infinity) - (dia(b) ?? Infinity) || a.id - b.id);
    const accion = LE_FALTA && (y => (ctx.puede("capturar") ? boton(LE_FALTA[0], () => ctx.formulario("Oportunidades", y, null, { intencion: LE_FALTA[1] }), { tipo: "chico llano", clase: "casa-encima registrar", "aria-label": `${LE_FALTA[0]}: ${y.cuenta?.nombre || ""}` }) : null));
    const alAnio = y => (y.anualizado == null ? "Sin monto" : `${mil(y.anualizado)}${y.enMoneda ? "" : ` miles de ${y.moneda.toLowerCase()}`} al año`), sin = L.filter(y => y.anualizado == null).length, ver = todo ? orden : orden.slice(0, A_LA_VISTA);
    const debajo = y => (!grupo ? alAnio(y) : grupo.clave === "sin-monto" ? y.etapa : `${y.etapa}, ${alAnio(y)}`), contratos = grupo?.contratos || [];
    const cuenta = [deOportunidades(L), !grupo && sin ? `${Fm.numero(sin)} sin monto` : "", grupo?.potencial > 0 ? `${t("pueden", "podían")} entrar ${mil(grupo.potencial)}` : ""].filter(Boolean).join("; ");
    return hoja(titulo, L.length ? cuenta : null,
      L.length ? ctx.hoy.tablaDePasos("mesOportunidades", titulo, [["lista", null, null, ver.map(y => ({ x: y, dias: dia(y) == null ? null : dia(y) - S.corte }))]], true, { debajo, ...(accion ? { accion } : {}) }) : null,
      L.length > A_LA_VISTA ? h("div", { class: "pie-lista" }, liga(todo ? "Ver menos" : `Ver las ${Fm.numero(L.length)}`, () => { todo = !todo; ctx.fundirZona(() => { $("#paraHoy").replaceWith(delMes(ctx.filtradas())); $("#btnMesTodo")?.focus({ preventScroll: true }); }, "#paraHoy"); }, { id: "btnMesTodo", "aria-expanded": String(todo) })) : null,
      contratos.length ? h("div", {}, h("h3", { class: "casa-h3" }, deContratos(contratos)), h("table", { class: "casa-tabla contratos", id: "mesContratos" }, h("tbody", {}, contratos.map(c => ctx.hoy.renglonDeContrato({ x: c, dias: c.diasAlVencimiento }))))) : null);
  }

  /* ---------- Formulario ---------- */
  // Lo que mueve lo que se está escribiendo: una oportunidad, en cuanto hay etapa, honorario y fecha de cierre; un contrato, en cuanto hay honorario y vencimiento.
  // v: los valores del formulario; el: el registro que se edita, o nulo en un alta
  function boceto(lista, v, el) {
    const enMoneda = !v.Moneda || v.Moneda === S.D.moneda, cuenta = S.D.cuentaPorId.get(Number(v.Cuenta))?.nombre || "Sin cuenta", id = el?.id ?? null;
    if (lista === "Contratos") {
      const anual = M.anualizado(v.TipoIngreso, v.Honorario), activo = v.EstadoContrato !== "Terminado";
      return anual > 0 && enMoneda && activo ? { lista, id, cuenta, anual, vence: v.FechaVencimiento || LEJOS, dias: v.FechaVencimiento ? Fm.dia(v.FechaVencimiento) - S.corte : null } : null;
    }
    const anual = M.anualizado(v.TipoIngreso, v.HonorarioEsperado), info = M.etapaInfo(S.D.etapas, v.Etapa), ponderado = info?.EsAbierta && anual > 0 ? anual * (info.Probabilidad ?? 0) : 0;
    return ponderado > 0 && enMoneda && v.FechaEsperadaCierre ? { lista, id, cuenta, anual, ponderado, cierre: v.FechaEsperadaCierre, etapa: v.Etapa, prob: info.Probabilidad } : null;
  }
  // Lo que dice la cifra: lo que suma esta pieza y, si todavía no se puede dibujar, qué falta para ponerla en su mes. Mientras no suma nada no hay cifra, sólo qué falta
  function dicho(lista, v, el, pieza) {
    if (lista === "Contratos") return { nombre: pieza ? (pieza.vence === LEJOS ? "Asegurado, sin fecha de vencimiento" : `Asegurado hasta el ${Fm.fecha(pieza.vence)}`) : v.EstadoContrato === "Terminado" ? "Deja de contar en lo asegurado" : v.Honorario == null ? "Falta el honorario para verlo en el año" : "No suma en miles de dólares", texto: pieza ? mil(pieza.anual) : "" };
    const info = M.etapaInfo(S.D.etapas, v.Etapa), faltan = [!v.Etapa && "la etapa", v.HonorarioEsperado == null && "el honorario", v.TipoIngreso == null && "el tipo de ingreso", !v.FechaEsperadaCierre && "la fecha de cierre"].filter(Boolean);
    // Con etapa y honorario ya se sabe cuánto suma, aunque todavía no tenga mes
    const anual = M.anualizado(v.TipoIngreso, v.HonorarioEsperado), vale = info?.EsAbierta && anual > 0 && (!v.Moneda || v.Moneda === S.D.moneda) ? anual * (info.Probabilidad ?? 0) : 0, parte = vale ? `${Fm.porcentaje(info.Probabilidad)} de ${mil(anual)} al año` : "", texto = vale ? `${el ? "" : "+"}${mil(vale)}` : "";
    if (pieza) return { nombre: `Puede entrar en ${Fm.MESES[Number(pieza.cierre.slice(5, 7)) - 1]}: ${parte}`, texto };
    // Corto, para que quepa en el teléfono: el campo que falta se ve abajo
    return { nombre: info && !info.EsAbierta ? "Ya no cuenta en lo que puede entrar" : vale ? `${parte}, sin fecha de cierre` : faltan.length > 1 ? `Faltan ${faltan.length} datos para ponerla en su mes` : faltan.length ? `Falta ${faltan[0]} para ponerla en su mes` : "No suma en miles de dólares", texto };
  }
  // Sin la meta: aquí importa el tamaño de la pieza, y la señal naranja es el botón de guardar. Devuelve la figura y cómo ponerla al día mientras se escribe
  function formulario(lista, v, el) {
    if (!casa() || !["Oportunidades", "Contratos"].includes(lista)) return null;
    const suya = clave(lista, el?.id), arma = x => { const p = boceto(lista, x, el); return datos(S.D, { boceto: p, arriba: dicho(lista, x, el, p) }); };
    const nodo = Object.assign(casa().anio(arma(v), { nombre: "Dónde queda en los próximos doce meses" }), { id: "anioFormulario" });
    nodo.classList.add("casa-anio--compacta");
    // Ya guardado, la pieza se llena y cae en su mes
    const asentar = id => { const x = S.D[lista === "Contratos" ? "contratos" : "oportunidades"].find(y => y.id === id); if (x) nodo.actualizar(datos(S.D, { arriba: dicho(lista, x.campos, x, boceto(lista, x.campos, x)) }), clave(lista, id)); };
    return { nodo, mover: x => nodo.actualizar(arma(x), suya), asentar };
  }
  return { tablero, delMes, formulario, elegido: () => elegido, olvidar: () => { elegido = null; resalta = null; figura = null; todo = false; ultimo = ""; } };
}
