// Pruebas del evaluador de fórmulas contra las fórmulas reales de esquema/listas.json.
// Uso: npm test (node --test "pruebas/unitarias/*.test.js")
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compilarFormula } from "../../src/formulas.js";
import { faltantesEtapa } from "../../src/modelo.js";

const esquema = JSON.parse(readFileSync(new URL("../../esquema/listas.json", import.meta.url), "utf8"));
const lista = n => esquema.listas.find(l => l.nombre === n);

test("la validación de Oportunidades coincide con los criterios de salida en las 512 combinaciones", () => {
  const formula = compilarFormula(lista("Oportunidades").validacion_de_lista.formula);
  const etapas = lista("Oportunidades").columnas.find(c => c.interno === "Etapa").opciones;
  const campos = ["HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre", "MotivoPerdida", "ProximoPaso", "FechaProximoPaso"];
  const valor = { HonorarioEsperado: 0, TipoIngreso: "Una sola vez", FechaEsperadaCierre: "2026-12-31", MotivoPerdida: "Precio", ProximoPaso: "Llamar", FechaProximoPaso: "2026-12-05" };
  let n = 0;
  for (const etapa of etapas) {
    for (let m = 0; m < 1 << campos.length; m++) {
      const r = { Etapa: etapa };
      campos.forEach((c, i) => { r[c] = m & (1 << i) ? valor[c] : null; });
      assert.equal(formula(r), faltantesEtapa(r).length === 0, `${etapa} ${JSON.stringify(r)}`);
      n++;
    }
  }
  assert.equal(n, 512);
  assert.deepEqual(formula.campos.sort(), ["Etapa", ...campos].sort());
});

test("un honorario de cero cuenta como capturado (no es vacío)", () => {
  const formula = compilarFormula(lista("Oportunidades").validacion_de_lista.formula);
  assert.equal(formula({ Etapa: "Propuesta enviada", HonorarioEsperado: 0, TipoIngreso: "Una sola vez", FechaEsperadaCierre: "2026-12-01", ProximoPaso: "x", FechaProximoPaso: "2026-12-02" }), true);
  assert.equal(formula({ Etapa: "Propuesta enviada", HonorarioEsperado: "", TipoIngreso: "Una sola vez", FechaEsperadaCierre: "2026-12-01", ProximoPaso: "x", FechaProximoPaso: "2026-12-02" }), false);
});

test("el correo de un contacto necesita «@» o quedar vacío", () => {
  const f = compilarFormula(lista("Contactos").columnas.find(c => c.interno === "Correo").validacion);
  assert.equal(f({ Correo: null }), true);
  assert.equal(f({ Correo: "persona@example.com" }), true);
  assert.equal(f({ Correo: "sin arroba" }), false);
});

test("operadores, texto con comillas dobles y funciones fuera del subconjunto", () => {
  assert.equal(compilarFormula('=[A]&"-"&[B]="x-""y"""')({ A: "x", B: '"y"' }), true);
  assert.equal(compilarFormula("=AND([N]>=1,[N]<=3,NOT([N]=2))")({ N: 3 }), true);
  assert.equal(compilarFormula("=LEN([T])=4")({ T: "hola" }), true);
  assert.equal(compilarFormula('=ISNUMBER(FIND("z",[T]))')({ T: "hola" }), false);
  assert.throws(() => compilarFormula("=TODAY()")({}), /no está en el subconjunto/);
  assert.throws(() => compilarFormula("=AND([A]"), /se esperaba/);
});
