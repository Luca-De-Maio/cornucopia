// Tests del script de trazabilidad con datos sintéticos (no lee los documentos reales).
import { expect, test } from "@playwright/test";
import type * as Lib from "../scripts/trazabilidad-lib.mjs";

let lib: typeof Lib;
test.beforeAll(async () => {
  lib = await import("../scripts/trazabilidad-lib.mjs");
});

const FO = `## 1. Estados\ntexto\n## 6. Seguridad\n1. una\n2. dos\n## 7. Medimos\n### 7.1 Uno\n### 7.2 Dos\n`;
const OP = `| ID | Requisito |\n|---|---|\n| AGR-01 | algo |\n| DIF-01 | algo |\n| DIF-A | algo |\n`;
const SRC = () => [...lib.foIds(FO), ...lib.opIds(OP)];
const INV = (estado = "pendiente", test = "—") =>
  `| ID | Estado | Test |\n|---|---|---|\n` +
  ["FO-§1.0", "FO-§6.1", "FO-§6.2", "FO-§7.1", "FO-§7.2", "DIF-01", "DIF-A"].map((id) => `| ${id} | pendiente | — |`).join("\n") +
  `\n| AGR-01 | ${estado} | ${test} |\n`;
const ok = (title: string) => ({ file: "tests/a.spec.ts", title, fullTitle: title, passed: true, skipped: false });
const SRC_TESTS = `test.describe("x", () => { test("AGR-01 permite algo", () => {}); test("AGR-01 rechaza otra", () => {}); });`;

function run(over: Partial<Parameters<typeof Lib.evaluate>[0]> = {}, opts?: Parameters<typeof Lib.evaluate>[1]) {
  return lib.evaluate({
    sourceIds: SRC(),
    inv: lib.inventory(INV()),
    tests: lib.testTitles(SRC_TESTS, "tests/a.spec.ts"),
    results: [ok("AGR-01 permite algo"), ok("AGR-01 rechaza otra")],
    hasReport: true,
    ...over,
  }, opts);
}

test("DIF-C permite inventario completo y evidencia válida", () => {
  expect(lib.foIds(FO)).toEqual(["FO-§1.0", "FO-§6.1", "FO-§6.2", "FO-§7.1", "FO-§7.2"]);
  const r = run({ inv: lib.inventory(INV("hecho", "a.spec.ts")) });
  expect(r.errors).toEqual([]);
  expect(r.byId["AGR-01"]).toMatchObject({ permite: 1, rechaza: 1 });
});

test("DIF-C rechaza ID faltante, desconocido o duplicado", () => {
  const sinFila = run({ inv: lib.inventory(INV()).filter((r) => r.id !== "AGR-01") });
  expect(sinFila.errors.join()).toMatch(/AGR-01/);
  const desconocido = run({ inv: [...lib.inventory(INV()), { id: "XYZ-09", estado: "pendiente", test: "" }] });
  expect(desconocido.errors.join()).toMatch(/desconocido.*XYZ-09/);
  const dup = run({ inv: [...lib.inventory(INV()), { id: "AGR-01", estado: "pendiente", test: "" }] });
  expect(dup.errors.join()).toMatch(/repetido.*AGR-01/);
});

test("DIF-C rechaza un comentario o un ID parecido como cobertura", () => {
  const src = `// test("AGR-01 permite algo")\nconst s = "AGR-01 rechaza";\ntest("AGR-010 permite otra cosa", () => {});`;
  const titles = lib.testTitles(src, "tests/b.spec.ts");
  expect(titles.map((t) => t.title)).toEqual(["AGR-010 permite otra cosa"]);
  expect(lib.mentions("AGR-010 permite", "AGR-01")).toBe(false);
  const r = run({ inv: lib.inventory(INV("hecho", "x")), tests: titles, results: [ok("AGR-010 permite otra cosa")] });
  expect(r.errors.join()).toMatch(/AGR-01: marcado hecho sin/);
});

test("DIF-C rechaza test.only y tests fallidos o salteados", () => {
  const only = run({ tests: lib.testTitles(`test.only("AGR-01 permite", () => {})`, "tests/c.spec.ts") });
  expect(only.errors.join()).toMatch(/test\.only/);
  const failed = run({ inv: lib.inventory(INV("hecho", "x")), results: [ok("AGR-01 permite algo"), { ...ok("AGR-01 rechaza otra"), passed: false }] });
  expect(failed.errors.join()).toMatch(/fallidos|sin un test/);
  const skipped = run({ inv: lib.inventory(INV("hecho", "x")), results: [ok("AGR-01 permite algo"), { ...ok("AGR-01 rechaza otra"), passed: false, skipped: true }] });
  expect(skipped.errors.join()).toMatch(/sin un test/);
});

test("DIF-C rechaza «hecho» sin reporte de ejecución ni evidencia anotada", () => {
  expect(run({ inv: lib.inventory(INV("hecho", "x")), hasReport: false }).errors.join()).toMatch(/no hay reporte/);
  expect(run({ inv: lib.inventory(INV("hecho", "—")) }).errors.join()).toMatch(/sin evidencia anotada/);
});

test("DIF-A rechaza (en modo estricto) un diferido sin test del flag apagado", () => {
  expect(run({}, { strict: false }).warnings.join()).not.toMatch(/DIF-01/); // DIF-01 está «pendiente» en el inventario de prueba
  const inv = lib.inventory(INV()).map((r) => (r.id === "DIF-01" ? { ...r, estado: "diferido" } : r));
  expect(run({ inv }).warnings.join()).toMatch(/DIF-01: diferido sin test/);
  expect(run({ inv }, { strict: true }).errors.join()).toMatch(/DIF-01: diferido sin test/);
});

test("FO-§9.0 permite un control parcial por IDs del paso", () => {
  expect(run({}, { ids: ["AGR-01"] }).errors).toEqual([]);
});

test("FO-§9.0 rechaza modo estricto con pendientes y --ids sin evidencia", () => {
  expect(run({}, { strict: true }).errors.join()).toMatch(/pendiente \(modo estricto\)/);
  expect(run({}, { ids: ["FO-§1.0"] }).errors.join()).toMatch(/--ids: FO-§1\.0/);
});

test("DIF-C permite leer el reporte JSON de Playwright", () => {
  const report = { suites: [{ title: "a.spec.ts", file: "a.spec.ts", specs: [], suites: [{ title: "grupo", specs: [
    { title: "AGR-01 permite algo", file: "a.spec.ts", tests: [{ projectName: "node", status: "expected", results: [{ status: "passed" }] }] },
    { title: "AGR-01 rechaza otra", file: "a.spec.ts", tests: [{ projectName: "node", status: "skipped", results: [] }] },
  ] }] }] };
  const rs = lib.reportResults(report);
  expect(rs.map((r) => [r.fullTitle, r.passed, r.skipped])).toEqual([
    ["grupo › AGR-01 permite algo", true, false],
    ["grupo › AGR-01 rechaza otra", false, true],
  ]);
});
