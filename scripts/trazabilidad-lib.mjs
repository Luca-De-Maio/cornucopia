// Trazabilidad: funciones puras (sin leer archivos) para cruzar requisitos, inventario, tests y reporte.
// Diseño en docs/TRAZABILIDAD.md. La CLI está en scripts/trazabilidad.mjs.
import ts from "typescript";

export const ESTADOS = ["hecho", "pendiente", "diferido"];
const OP_ID = /^[A-Z]{3}-(?:\d{2}|[A-Z])$/;

/** Celdas de una fila de tabla markdown. */
function cells(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

/** Tablas markdown de un texto: [{header: string[], rows: string[][]}]. */
export function tables(md) {
  const out = [];
  const lines = md.split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].trim().startsWith("|") || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) continue;
    const header = cells(lines[i]);
    const rows = [];
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith("|"); j++) rows.push(cells(lines[j]));
    out.push({ header, rows });
    i = j - 1;
  }
  return out;
}

/** IDs de OPERACION-Y-POSVENTA: primera celda de filas de tablas cuyo encabezado empieza con «ID». */
export function opIds(md) {
  const ids = [];
  for (const t of tables(md)) {
    if (t.header[0] !== "ID") continue;
    for (const r of t.rows) if (OP_ID.test(r[0])) ids.push(r[0]);
  }
  return ids;
}

/**
 * IDs de FLUJO-ORDENES derivados de su estructura: «## n» con «### n.m» da FO-§n.m; §6 da una por regla
 * numerada; el resto FO-§n.0. Solo secciones 1 a 9.
 */
export function foIds(md) {
  const lines = md.split("\n");
  const sections = [];
  let cur = null;
  for (const l of lines) {
    const h2 = /^## (\d+)\.\s/.exec(l);
    const h3 = /^### (\d+)\.(\d+)\s/.exec(l);
    if (h2) { cur = { n: Number(h2[1]), subs: [], rules: 0 }; sections.push(cur); continue; }
    if (/^## /.test(l)) { cur = null; continue; }
    if (!cur) continue;
    if (h3 && Number(h3[1]) === cur.n) cur.subs.push(Number(h3[2]));
    else if (cur.n === 6) { const m = /^(\d+)\.\s/.exec(l); if (m) cur.rules = Math.max(cur.rules, Number(m[1])); }
  }
  const ids = [];
  for (const s of sections) {
    if (s.n < 1 || s.n > 9) continue;
    if (s.n === 6) for (let k = 1; k <= s.rules; k++) ids.push(`FO-§6.${k}`);
    else if (s.subs.length) for (const k of s.subs) ids.push(`FO-§${s.n}.${k}`);
    else ids.push(`FO-§${s.n}.0`);
  }
  return ids;
}

/** Inventario de TRAZABILIDAD.md: filas de tablas con columnas «ID» y «Estado». */
export function inventory(md) {
  const rows = [];
  for (const t of tables(md)) {
    const iId = t.header.indexOf("ID");
    const iEst = t.header.indexOf("Estado");
    if (iId !== 0 || iEst < 0) continue;
    const iTest = t.header.findIndex((h) => /^Test/.test(h));
    for (const r of t.rows) {
      const id = r[iId];
      if (!(OP_ID.test(id) || /^FO-§\d+\.\d+$/.test(id))) continue;
      rows.push({ id, estado: r[iEst].split(/\s/)[0], test: iTest >= 0 ? r[iTest] ?? "" : "" });
    }
  }
  return rows;
}

/** Títulos literales de test(...) en un archivo, con los describe que los envuelven. Detecta test.only. */
export function testTitles(source, file) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  const literal = (n) => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null);
  const callee = (e) => {
    const parts = [];
    let x = e;
    while (ts.isPropertyAccessExpression(x)) { parts.unshift(x.name.text); x = x.expression; }
    if (ts.isIdentifier(x)) parts.unshift(x.text);
    return parts;
  };
  function visit(node, describes) {
    if (ts.isCallExpression(node)) {
      const c = callee(node.expression);
      if (c[0] === "test") {
        const title = literal(node.arguments[0]);
        if (c[1] === "describe") {
          const next = title ? [...describes, title] : describes;
          node.arguments.forEach((a) => visit(a, next));
          if (c.includes("only")) found.push({ file, title: title ?? "", describes, kind: "describe.only" });
          return;
        }
        const kind = c.length === 1 ? "test" : c[1];
        if (["test", "only", "skip", "fixme", "fail"].includes(kind)) {
          found.push({ file, title, describes, kind, dynamic: title === null });
        }
      }
    }
    ts.forEachChild(node, (n) => visit(n, describes));
  }
  visit(sf, []);
  return found;
}

/** Resultados del reporte JSON de Playwright: [{file, title, fullTitle, project, passed, skipped}]. */
export function reportResults(report) {
  const out = [];
  function walk(suite, chain) {
    const here = suite.title && !/\.spec\.ts$/.test(suite.title) ? [...chain, suite.title] : chain;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const last = t.results?.[t.results.length - 1];
        out.push({
          file: spec.file ?? suite.file,
          title: spec.title,
          fullTitle: [...here, spec.title].join(" › "),
          project: t.projectName,
          passed: t.status === "expected" && last?.status === "passed",
          skipped: t.status === "skipped",
        });
      }
    }
    for (const s of suite.suites ?? []) walk(s, here);
  }
  for (const s of report?.suites ?? []) walk(s, []);
  return out;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** ¿El título nombra este ID como palabra completa? (DEV-01 no coincide con DEV-010). */
export function mentions(title, id) {
  return new RegExp(`(^|[^A-Za-z0-9§.-])${esc(id)}(?![0-9A-Za-z.]|-\\d)`).test(title);
}
const verb = (title, id, v) => new RegExp(`${esc(id)}[^\\n]*?\\b${v}`).test(title) && mentions(title, id);

/**
 * Cruza todo. Devuelve {errors, warnings, byId, totals}. `errors` hacen fallar la CLI.
 * opts: {ids?: string[], strict?: boolean}
 */
export function evaluate({ sourceIds, inv, tests, results, hasReport }, opts = {}) {
  const errors = [];
  const warnings = [];
  const seen = new Map();
  for (const r of inv) seen.set(r.id, (seen.get(r.id) ?? 0) + 1);
  for (const [id, n] of seen) if (n > 1) errors.push(`ID repetido en el inventario: ${id}`);
  const src = new Set(sourceIds);
  const dupSrc = sourceIds.filter((id, i) => sourceIds.indexOf(id) !== i);
  for (const id of new Set(dupSrc)) errors.push(`ID repetido en las especificaciones: ${id}`);
  for (const id of src) if (!seen.has(id)) errors.push(`ID de la especificación sin fila en TRAZABILIDAD.md: ${id}`);
  for (const id of seen.keys()) if (!src.has(id)) errors.push(`ID desconocido en TRAZABILIDAD.md (no está en las especificaciones): ${id}`);

  for (const t of tests) {
    if (t.kind === "only" || t.kind === "describe.only") errors.push(`test.only en ${t.file}: «${t.title}»`);
  }

  const byId = {};
  for (const r of inv) {
    const named = tests.filter((t) => t.title && mentions(t.title, r.id));
    const ran = results.filter((x) => mentions(x.title, r.id));
    const passedAllow = ran.filter((x) => x.passed && verb(x.title, r.id, "permite"));
    const passedDeny = ran.filter((x) => x.passed && verb(x.title, r.id, "rechaza"));
    const notRun = named.filter((t) => !results.some((x) => x.title === t.title && x.file?.endsWith(t.file.split("/").pop())));
    byId[r.id] = {
      estado: r.estado,
      tests: named.length,
      permite: passedAllow.length,
      rechaza: passedDeny.length,
      fallidos: ran.filter((x) => !x.passed && !x.skipped).map((x) => x.fullTitle),
      sinEjecutar: hasReport ? notRun.map((t) => t.title) : [],
    };
    const e = byId[r.id];
    if (!ESTADOS.includes(r.estado)) errors.push(`${r.id}: estado inválido «${r.estado}» (hecho, pendiente o diferido)`);
    if (e.fallidos.length) errors.push(`${r.id}: tests fallidos: ${e.fallidos.join("; ")}`);
    if (r.estado === "hecho") {
      if (!hasReport) errors.push(`${r.id}: marcado hecho pero no hay reporte de ejecución (correr npm test primero)`);
      else if (!e.permite || !e.rechaza) errors.push(`${r.id}: marcado hecho sin un test «permite» y uno «rechaza» que hayan pasado`);
      if (!r.test || r.test === "—") errors.push(`${r.id}: marcado hecho sin evidencia anotada en la columna de tests`);
    }
    if (r.estado === "diferido" && /^DIF-\d\d$/.test(r.id) && hasReport && !e.rechaza)
      (opts.strict ? errors : warnings).push(`${r.id}: diferido sin test «rechaza» del flag apagado`);
    if (r.estado === "pendiente" && opts.strict) errors.push(`${r.id}: pendiente (modo estricto)`);
    if (e.sinEjecutar.length) warnings.push(`${r.id}: tests encontrados que no corrieron: ${e.sinEjecutar.join("; ")}`);
  }
  for (const id of opts.ids ?? []) {
    const e = byId[id];
    if (!e) errors.push(`--ids: ${id} no está en el inventario`);
    else if (!hasReport) errors.push(`--ids: ${id} sin reporte de ejecución`);
    else if (!e.permite || !e.rechaza) errors.push(`--ids: ${id} necesita un test «permite» y uno «rechaza» que hayan pasado`);
  }
  const totals = { hecho: 0, pendiente: 0, diferido: 0 };
  for (const r of inv) if (r.estado in totals) totals[r.estado]++;
  return { errors, warnings, byId, totals };
}
