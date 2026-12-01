// Evaluador del subconjunto de fórmulas de SharePoint que usa el esquema (validación de lista y
// de columna): =, <>, <, >, <=, >=, &, + - * /, AND, OR, IF, NOT, ISBLANK, ISNUMBER, FIND, LEN,
// TRUE y FALSE, con columnas entre corchetes. El servidor simulado evalúa la MISMA fórmula que
// está en esquema/listas.json, y la interfaz la usa para avisar antes de guardar; la regla que
// cuenta es la que aplica SharePoint al escribir.

const ERROR = Object.freeze({ error: "#VALUE!" });
const esError = v => v === ERROR;
const vacio = v => v == null || v === "";

function tokenizar(texto) {
  const t = [];
  let i = 0;
  while (i < texto.length) {
    const c = texto[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "[") {
      const j = texto.indexOf("]", i);
      if (j < 0) throw new Error("Fórmula: falta «]».");
      t.push({ tipo: "campo", valor: texto.slice(i + 1, j) }); i = j + 1; continue;
    }
    if (c === '"') {
      let s = "", j = i + 1;
      for (;;) {
        if (j >= texto.length) throw new Error("Fórmula: texto sin cerrar.");
        if (texto[j] === '"') { if (texto[j + 1] === '"') { s += '"'; j += 2; continue; } break; }
        s += texto[j++];
      }
      t.push({ tipo: "texto", valor: s }); i = j + 1; continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^[0-9]*\.?[0-9]+/.exec(texto.slice(i));
      t.push({ tipo: "numero", valor: Number(m[0]) }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(texto.slice(i));
      t.push({ tipo: "nombre", valor: m[0].toUpperCase() }); i += m[0].length; continue;
    }
    const dos = texto.slice(i, i + 2);
    if (["<>", "<=", ">="].includes(dos)) { t.push({ tipo: "op", valor: dos }); i += 2; continue; }
    if ("=<>&+-*/(),".includes(c)) { t.push({ tipo: c === "(" || c === ")" || c === "," ? c : "op", valor: c }); i++; continue; }
    throw new Error(`Fórmula: carácter inesperado «${c}».`);
  }
  return t;
}

function analizar(tokens) {
  let p = 0;
  const ver = () => tokens[p];
  const tomar = tipo => { const k = tokens[p]; if (!k || (tipo && k.tipo !== tipo)) throw new Error(`Fórmula: se esperaba ${tipo}.`); p++; return k; };
  const binaria = (sub, ops) => () => {
    let izq = sub();
    while (ver() && ver().tipo === "op" && ops.includes(ver().valor)) { const op = tomar().valor; izq = { op, izq, der: sub() }; }
    return izq;
  };
  const primaria = () => {
    const k = ver();
    if (!k) throw new Error("Fórmula incompleta.");
    if (k.tipo === "op" && k.valor === "-") { tomar(); return { op: "neg", arg: primaria() }; }
    if (k.tipo === "numero" || k.tipo === "texto") { tomar(); return { lit: k.valor }; }
    if (k.tipo === "campo") { tomar(); return { campo: k.valor }; }
    if (k.tipo === "(") { tomar(); const e = comparacion(); tomar(")"); return e; }
    if (k.tipo === "nombre") {
      tomar();
      if (k.valor === "TRUE" && (!ver() || ver().tipo !== "(")) return { lit: true };
      if (k.valor === "FALSE" && (!ver() || ver().tipo !== "(")) return { lit: false };
      tomar("(");
      const args = [];
      if (ver() && ver().tipo !== ")") { args.push(comparacion()); while (ver() && ver().tipo === ",") { tomar(); args.push(comparacion()); } }
      tomar(")");
      return { fn: k.valor, args };
    }
    throw new Error(`Fórmula: no se esperaba «${k.valor}».`);
  };
  const termino = binaria(primaria, ["*", "/"]);
  const suma = binaria(termino, ["+", "-"]);
  const concat = binaria(suma, ["&"]);
  const comparacion = binaria(concat, ["=", "<>", "<", ">", "<=", ">="]);
  const arbol = comparacion();
  if (p !== tokens.length) throw new Error("Fórmula: sobran elementos al final.");
  return arbol;
}

const comoTexto = v => (v == null ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v));
function comparar(a, b) {
  if (vacio(a) && vacio(b)) return 0;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" || typeof b === "boolean") return Number(a === true) - Number(b === true);
  return comoTexto(a).toLocaleLowerCase("es").localeCompare(comoTexto(b).toLocaleLowerCase("es"), "es");
}
const verdadero = v => (esError(v) ? false : v === true || (typeof v === "number" && v !== 0) || (typeof v === "string" && v.toUpperCase() === "TRUE"));

function evaluar(n, registro) {
  if ("lit" in n) return n.lit;
  if ("campo" in n) { const v = registro[n.campo]; return v === undefined ? null : v; }
  if (n.op === "neg") { const v = evaluar(n.arg, registro); return esError(v) ? v : -Number(v); }
  if (n.op) {
    const a = evaluar(n.izq, registro), b = evaluar(n.der, registro);
    if (esError(a)) return a; if (esError(b)) return b;
    switch (n.op) {
      case "=": return comparar(a, b) === 0;
      case "<>": return comparar(a, b) !== 0;
      case "<": return comparar(a, b) < 0;
      case ">": return comparar(a, b) > 0;
      case "<=": return comparar(a, b) <= 0;
      case ">=": return comparar(a, b) >= 0;
      case "&": return comoTexto(a) + comoTexto(b);
      case "+": return Number(a || 0) + Number(b || 0);
      case "-": return Number(a || 0) - Number(b || 0);
      case "*": return Number(a || 0) * Number(b || 0);
      case "/": return Number(b || 0) === 0 ? ERROR : Number(a || 0) / Number(b);
    }
  }
  const args = n.args;
  const val = i => evaluar(args[i], registro);
  switch (n.fn) {
    case "AND": return args.every(a => verdadero(evaluar(a, registro)));
    case "OR": return args.some(a => verdadero(evaluar(a, registro)));
    case "NOT": return !verdadero(val(0));
    case "IF": return verdadero(val(0)) ? val(1) : (args.length > 2 ? val(2) : false);
    case "ISBLANK": { const v = val(0); return !esError(v) && vacio(v); }
    case "ISNUMBER": { const v = val(0); return typeof v === "number" && isFinite(v); }
    case "LEN": { const v = val(0); return esError(v) ? v : comoTexto(v).length; }
    case "FIND": {
      const aguja = val(0), pajar = val(1);
      if (esError(aguja) || esError(pajar)) return ERROR;
      const i = comoTexto(pajar).indexOf(comoTexto(aguja));
      return i < 0 ? ERROR : i + 1;
    }
    default: throw new Error(`Fórmula: la función ${n.fn} no está en el subconjunto admitido.`);
  }
}

function camposDe(n, acc = new Set()) {
  if (!n) return acc;
  if ("campo" in n) acc.add(n.campo);
  if (n.izq) camposDe(n.izq, acc);
  if (n.der) camposDe(n.der, acc);
  if (n.arg) camposDe(n.arg, acc);
  if (n.args) n.args.forEach(a => camposDe(a, acc));
  return acc;
}

// Compila una fórmula («=AND(…)») y devuelve una función que la evalúa sobre un registro
// { NombreInterno: valor }. El resultado es verdadero si el registro cumple la validación.
export function compilarFormula(formula) {
  const texto = String(formula || "").trim().replace(/^=/, "");
  const arbol = analizar(tokenizar(texto));
  const fn = registro => verdadero(evaluar(arbol, registro || {}));
  fn.campos = [...camposDe(arbol)];
  return fn;
}
