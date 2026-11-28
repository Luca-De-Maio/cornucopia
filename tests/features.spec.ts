// Funciones diferidas (DIF-*): apagadas, con ruta reservada que responde 404 sin revelar nada.
import { expect, test } from "@playwright/test";
import { dispatchFuture, FUTURE_FEATURES, FUTURE_HANDLERS, isEnabled } from "../src/lib/features";

const SLUGS = Object.keys(FUTURE_FEATURES) as (keyof typeof FUTURE_FEATURES)[];

test("DIF-A rechaza encender un flag con un valor que no sea exactamente 1", () => {
  for (const v of [undefined, "", "0", "true", "yes", " 1"]) expect(isEnabled("gps", { FEATURE_DIF_02: v })).toBe(false);
  expect(isEnabled("no-existe", { FEATURE_DIF_02: "1" })).toBe(false);
});

test("DIF-A permite un handler falso solo con el flag encendido", async () => {
  let calls = 0;
  const fake = () => { calls++; return new Response("ok"); };
  const req = new Request("http://x/api/futuro/gps");
  expect((await dispatchFuture("gps", req, {}, { gps: fake })).status).toBe(404);
  expect(calls).toBe(0);
  expect((await dispatchFuture("gps", req, { FEATURE_DIF_02: "1" }, {})).status).toBe(404); // flag sin handler
  expect((await dispatchFuture("gps", req, { FEATURE_DIF_02: "1" }, { gps: fake })).status).toBe(200);
  expect(calls).toBe(1);
});

test("DIF-B rechaza: ninguna función diferida tiene handler real registrado", () => {
  expect(Object.keys(FUTURE_HANDLERS)).toEqual([]);
});

for (const slug of SLUGS) {
  const id = FUTURE_FEATURES[slug].id;
  test(`${id} rechaza /api/futuro/${slug} con el flag apagado (404, GET y POST)`, async ({ request }) => {
    for (const method of ["get", "post"] as const) {
      const res = await request[method](`/api/futuro/${slug}`);
      expect(res.status()).toBe(404);
      expect(res.headers()["cache-control"]).toContain("no-store");
    }
  });
}

test("DIF-A rechaza con el mismo 404 una ruta futura inexistente", async ({ request }) => {
  const a = await request.get("/api/futuro/seguimiento");
  const b = await request.get("/api/futuro/no-existe");
  expect([a.status(), b.status()]).toEqual([404, 404]);
  expect(await a.text()).toBe(await b.text());
});
