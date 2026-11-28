// P14: dirección verificada y zonas, con un geocodificador falso (sin red) y un polígono de prueba.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { changeAddress, checkAddress, confirmPin, inPolygon, normalizeAddress, recordGeo, setGeocoder, type GeoHit } from "../src/lib/geo";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, type Actor } from "../src/lib/orders";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-geo-")), "g.db");
}
// Cuadrado de prueba (no es una zona real): lng −58.45…−58.40, lat −34.60…−34.56.
const TEST_ZONES = JSON.stringify({ version: "test-1", zones: [{ name: "Prueba", polygon: [[-58.45, -34.6], [-58.4, -34.6], [-58.4, -34.56], [-58.45, -34.56]] }] });
const calls: string[] = [];
const book: Record<string, GeoHit> = {
  "gorriti 4500, caba": { status: "resuelta", lat: -34.585, lng: -58.425 },
  "rivadavia 9000, caba": { status: "resuelta", lat: -34.63, lng: -58.48 },
  "san martin 100, caba": { status: "ambigua" },
};
let down = false;
const fake = { name: "fake", async geocode(q: string) { calls.push(q); if (down) throw new Error("caído"); return book[q] ?? { status: "no_encontrada" as const }; } };

test.beforeEach(() => {
  process.env.DELIVERY_ZONES = TEST_ZONES;
  setGeocoder(fake);
  down = false;
});
test.afterAll(() => {
  delete process.env.DELIVERY_ZONES;
  setGeocoder(null);
});

let n = Math.floor(Math.random() * 5000);
function order(address = "Gorriti 4500, 3° B") {
  const now = new Date("2032-03-01T15:00:00Z");
  const r = data.createOrder(
    { name: "Geo Test", phone: `11 6600 ${String(++n).padStart(4, "0")}`, address, zone: "Palermo", deliveryDate: deliveryDates(now, 1)[0], window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: data.listProducts()[0].id, qty: 1 }] },
    now,
  );
  if (!r.ok) throw new Error(r.error);
  return data.getOrderByNumber(r.number)!;
}
const geo = (id: number) => db().prepare("SELECT geo_status, geo_lat, geo_lng, geo_zone, geo_zones_version, pin_confirmed_at FROM orders WHERE id = ?").get(id) as Record<string, unknown>;

test("RUT-01 permite resolver una dirección dentro de la zona y mandar al proveedor solo calle y altura", async () => {
  calls.length = 0;
  const c = await checkAddress("Gorriti 4500, 3° B, timbre Ana");
  expect(c).toMatchObject({ status: "resuelta", zone: "Prueba", version: "test-1" });
  expect(calls).toEqual(["gorriti 4500, caba"]);
  const id = order();
  recordGeo(id, c);
  expect(geo(id)).toMatchObject({ geo_status: "resuelta", geo_zone: "Prueba", geo_zones_version: "test-1" });
});

test("RUT-01 rechaza fuera de zona, ambigua o con el servicio caído, sin confirmar nada", async () => {
  expect((await checkAddress("Rivadavia 9000")).status).toBe("fuera");
  expect((await checkAddress("San Martín 100")).status).toBe("ambigua");
  expect((await checkAddress("sin número")).status).toBe("ambigua");
  down = true;
  expect((await checkAddress("Cabildo 2000")).status).toBe("sin_servicio");
  // El servicio caído no queda en caché: la próxima vez se vuelve a consultar.
  down = false;
  calls.length = 0;
  await checkAddress("Cabildo 2000");
  expect(calls).toEqual(["cabildo 2000, caba"]);
});

test("RUT-01 permite reintentar sin geocodificar otra vez una dirección igual", async () => {
  await checkAddress("Gorriti 4500");
  calls.length = 0;
  await checkAddress("  GORRITI   4500 , piso 2");
  expect(calls).toEqual([]);
});

test("RUT-01 rechaza verificar si no hay zonas cargadas: queda sin verificar, no se inventa nada", async () => {
  delete process.env.DELIVERY_ZONES;
  calls.length = 0;
  expect(await checkAddress("Gorriti 4500")).toEqual({ status: "sin_verificar" });
  expect(calls).toEqual([]);
  const id = order();
  expect(geo(id)).toMatchObject({ geo_status: "sin_verificar", geo_lat: null });
});

test("RUT-02 permite confirmar el pin cerca de la dirección y dentro de la zona", async () => {
  const id = order();
  recordGeo(id, await checkAddress("Gorriti 4500"));
  expect(confirmPin(id, -58.4255, -34.5852, ADMIN).ok).toBe(true);
  expect(geo(id)).toMatchObject({ geo_status: "confirmada", geo_lng: -58.4255 });
  expect(geo(id).pin_confirmed_at).not.toBeNull();
});

test("RUT-02 rechaza un pin adulterado, lejos, fuera de zona o sin dirección resuelta", async () => {
  const id = order();
  recordGeo(id, await checkAddress("Gorriti 4500"));
  expect(confirmPin(id, -58.40, -34.585, ADMIN)).toMatchObject({ ok: false, error: /lejos/ });
  expect(confirmPin(id, Number.NaN, -34.585, ADMIN)).toMatchObject({ ok: false, error: /inválida/ });
  expect(confirmPin(order(), -58.425, -34.585, ADMIN)).toMatchObject({ ok: false, error: /no está resuelta/ });
  // Borde de la zona: resuelto dentro pero el pin sale afuera.
  book["borde 1, caba"] = { status: "resuelta", lat: -34.5605, lng: -58.43 };
  const edge = order("Borde 1");
  recordGeo(edge, await checkAddress("Borde 1"));
  expect(confirmPin(edge, -58.43, -34.5595, ADMIN)).toMatchObject({ ok: false, error: /fuera/ });
});

test("FO-§6.7 permite cambiar la dirección y obliga a volver a confirmar el pin", async () => {
  const id = order();
  recordGeo(id, await checkAddress("Gorriti 4500"));
  confirmPin(id, -58.425, -34.585, ADMIN);
  expect(changeAddress(id, "Gorriti 4600", ADMIN).ok).toBe(true);
  expect(geo(id)).toMatchObject({ geo_status: "sin_verificar", geo_lat: null, pin_confirmed_at: null });
});

test("FO-§6.7 rechaza cambiar la dirección sin ser admin, y normaliza sin piso ni depto", () => {
  const arm: Actor = { kind: "staff", id: "staff:a", role: "armador" };
  expect(changeAddress(order(), "Gorriti 4600", arm)).toMatchObject({ ok: false });
  expect(normalizeAddress("Av. Santa Fe 3200 piso 4 dto B")).toBe("av. santa fe 3200, caba");
  expect(normalizeAddress("Gorriti 4500, 3° B")).toBe("gorriti 4500, caba");
  expect(normalizeAddress("123")).toBeNull();
  expect(inPolygon(-58.42, -34.58, [[-58.45, -34.6], [-58.4, -34.6], [-58.4, -34.56], [-58.45, -34.56]])).toBe(true);
});
