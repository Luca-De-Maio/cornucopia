import { expect, test } from "@playwright/test";
import { MIN_ORDER, SHIPPING_UNDER_MIN } from "../src/lib/config";
import { consolidate, deliveryDates, quote, validQty, weightAdjustment } from "../src/lib/logic";

const kg = (id: number, price: number) => ({ id, price, unit: "kg" as const, step: 0.5 });

test.describe("cotización", () => {
  test("cobra envío abajo del mínimo y no arriba", () => {
    expect(quote([{ product: kg(1, 1000), qty: 2 }]).shipping).toBe(SHIPPING_UNDER_MIN);
    expect(quote([{ product: kg(1, MIN_ORDER), qty: 1 }]).shipping).toBe(0);
    expect(quote([]).shipping).toBe(0);
  });

  test("usa el saldo a favor sin pasar del total y suma la deuda", () => {
    const lines = [{ product: kg(1, 40_000), qty: 1 }];
    expect(quote(lines, 5_000).total).toBe(35_000);
    expect(quote(lines, 90_000).creditApplied).toBe(40_000);
    expect(quote(lines, -300).total).toBe(40_300);
  });
});

test.describe("ajuste por peso", () => {
  test("pesó menos: saldo a favor completo", () => {
    expect(weightAdjustment("kg", 2000, 1.5, 1.4)).toBe(-200);
  });
  test("pesó más: se cobra hasta el 10 %", () => {
    expect(weightAdjustment("kg", 2000, 1.5, 1.55)).toBe(100);
    expect(weightAdjustment("kg", 2000, 1.5, 2)).toBe(300); // tope: 10 % de $3.000
  });
  test("por unidad o sin pesar: sin ajuste", () => {
    expect(weightAdjustment("unidad", 2000, 2, 0.5)).toBe(0);
    expect(weightAdjustment("kg", 2000, 1, null)).toBe(0);
  });
});

test("cantidades válidas según el paso", () => {
  expect(validQty(1.5, 0.5)).toBe(true);
  expect(validQty(1.25, 0.5)).toBe(false);
  expect(validQty(0, 1)).toBe(false);
  expect(validQty(3, 1)).toBe(true);
});

test("consolida pedidos y redondea a bultos", () => {
  const papa = { id: 1, name: "Papa", unit: "kg" as const, supplier: "A", bulto_label: "18 kg", bulto_qty: 18 };
  const palta = { id: 2, name: "Palta", unit: "unidad" as const, supplier: "B", bulto_label: "45 u.", bulto_qty: 45 };
  const rows = consolidate([
    ...Array.from({ length: 12 }, () => ({ product: papa, qty: 1.5 })),
    { product: papa, qty: 0.5 },
    { product: palta, qty: 2 },
  ]);
  const p = rows.find((r) => r.name === "Papa")!;
  expect(p.ordered).toBe(18.5);
  expect(p.bultos).toBe(2);
  expect(p.leftover).toBe(17.5);
  expect(p.orders).toBe(13);
  expect(rows.find((r) => r.name === "Palta")!.bultos).toBe(1);
  // Exacto: 12 × 1,5 = 18 → un bulto, sin sobrante.
  const exact = consolidate(Array.from({ length: 12 }, () => ({ product: papa, qty: 1.5 })))[0];
  expect([exact.bultos, exact.leftover]).toEqual([1, 0]);
});

test.describe("fechas de reparto (jueves, cierre 21 h del miércoles)", () => {
  // 2026-11-25 es miércoles.
  test("miércoles 20:59 AR todavía entra para el jueves", () => {
    const now = new Date("2026-11-25T23:59:00Z"); // 20:59 en Argentina
    expect(deliveryDates(now, 1)).toEqual(["2026-11-26"]);
  });
  test("miércoles 21:00 AR pasa al jueves siguiente", () => {
    const now = new Date("2026-11-26T00:00:00Z"); // 21:00 en Argentina
    expect(deliveryDates(now, 2)).toEqual(["2026-12-03", "2026-12-10"]);
  });
});
