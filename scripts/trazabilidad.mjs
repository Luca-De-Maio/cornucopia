#!/usr/bin/env node
// Uso: npm run trazabilidad [-- --ids CLI-01,FO-§6.3] [--strict] [--json] [--report reports/playwright.json]
// Lee las especificaciones, el inventario, los tests y el reporte de la última corrida de Playwright.
// No modifica nada. Sale con 1 si hay incoherencias, «hecho» sin evidencia o lo que pida --ids/--strict.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate, foIds, inventory, opIds, reportResults, testTitles } from "./trazabilidad-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const strict = args.includes("--strict");
const asJson = args.includes("--json");
const ids = (opt("--ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const reportPath = path.resolve(root, opt("--report") ?? "reports/playwright.json");

const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const sourceIds = [...foIds(read("docs/FLUJO-ORDENES.md")), ...opIds(read("docs/OPERACION-Y-POSVENTA.md"))];
const inv = inventory(read("docs/TRAZABILIDAD.md"));

const testFiles = fs.readdirSync(path.join(root, "tests"), { recursive: true })
  .map(String).filter((f) => f.endsWith(".spec.ts"));
const tests = testFiles.flatMap((f) => testTitles(read(path.join("tests", f)), `tests/${f}`));

let results = [];
const hasReport = fs.existsSync(reportPath);
if (hasReport) results = reportResults(JSON.parse(fs.readFileSync(reportPath, "utf8")));

const r = evaluate({ sourceIds, inv, tests, results, hasReport }, { ids, strict });

if (asJson) {
  console.log(JSON.stringify({ ...r, report: hasReport ? path.relative(root, reportPath) : null }, null, 2));
} else {
  const pend = Object.entries(r.byId).filter(([, e]) => e.estado === "pendiente");
  console.log(`Trazabilidad: ${inv.length} IDs · ${r.totals.hecho} hechos · ${r.totals.pendiente} pendientes · ${r.totals.diferido} diferidos`);
  console.log(hasReport ? `Reporte de ejecución: ${path.relative(root, reportPath)}` : "Sin reporte de ejecución: corré npm test antes.");
  const done = Object.entries(r.byId).filter(([, e]) => e.estado === "hecho");
  if (done.length) console.log(`\nHechos:\n${done.map(([id, e]) => `  ✓ ${id}  (${e.permite} permite · ${e.rechaza} rechaza)`).join("\n")}`);
  const partial = pend.filter(([, e]) => e.permite || e.rechaza);
  if (partial.length) console.log(`\nPendientes con tests parciales:\n${partial.map(([id, e]) => `  ~ ${id}  (${e.permite} permite · ${e.rechaza} rechaza)`).join("\n")}`);
  console.log(`\nPendientes sin tests: ${pend.filter(([, e]) => !e.permite && !e.rechaza).length}`);
  if (r.warnings.length) console.log(`\nAvisos:\n${r.warnings.map((w) => `  ! ${w}`).join("\n")}`);
  if (r.errors.length) console.log(`\nErrores:\n${r.errors.map((e) => `  ✗ ${e}`).join("\n")}`);
  else console.log("\nSin errores.");
}
process.exit(r.errors.length ? 1 : 0);
