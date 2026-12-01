import { expect, test } from "@playwright/test";
import { chatEnabled, cleanTurns, normalizeProposal, systemPrompt } from "../src/lib/chat";
import type { Product } from "../src/lib/types";

const P = (id: number, name: string, unit: Product["unit"], step: number, price: number): Product =>
  ({ id, slug: name.toLowerCase(), name, category: "Verduras", unit, step, est_kg: 1, bulto_qty: 10, bulto_label: "", presentation: "", storage: "ambiente", supplier: "", price, active: 1, sort: id }) as Product;

const products = [P(1, "Papa", "kg", 0.5, 2000), P(2, "Lechuga", "unidad", 1, 1500), P(3, "Huevos", "maple", 1, 5500)];

test("el chat solo se prende con el flag y una credencial", () => {
  expect(chatEnabled({})).toBe(false);
  expect(chatEnabled({ CHAT_ENABLED: "1" })).toBe(false);
  expect(chatEnabled({ ANTHROPIC_API_KEY: "x" })).toBe(false);
  expect(chatEnabled({ CHAT_ENABLED: "1", ANTHROPIC_API_KEY: "x" })).toBe(true);
});

test("la propuesta se ajusta al catálogo: ids que existen, múltiplos del paso, sin repetidos, con topes", () => {
  const lines = normalizeProposal(
    [
      { id: 1, cantidad: 1.2 }, // → 1 kg (múltiplo de 0,5)
      { id: 1, cantidad: 3 }, // repetido: se ignora
      { id: 99, cantidad: 2 }, // no existe
      { id: 2, cantidad: 0 }, // mínimo un paso
      { id: 3, cantidad: 500 }, // tope de 30 unidades
    ],
    products,
  );
  expect(lines.map((l) => [l.productId, l.qty, l.amount])).toEqual([
    [1, 1, 2000],
    [2, 1, 1500],
    [3, 30, 165000],
  ]);
});

test("la conversación que manda el navegador se valida", () => {
  expect(cleanTurns([{ role: "user", content: "somos 2" }])).toEqual([{ role: "user", content: "somos 2" }]);
  expect(cleanTurns([])).toBeNull();
  expect(cleanTurns([{ role: "assistant", content: "hola" }])).toBeNull(); // tiene que arrancar el usuario
  expect(cleanTurns([{ role: "user", content: "a" }, { role: "user", content: "b" }])).toBeNull(); // alternados
  expect(cleanTurns([{ role: "system", content: "x" }])).toBeNull();
  const long = Array.from({ length: 25 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x" }));
  expect(cleanTurns(long)).toBeNull(); // más de 12 mensajes del usuario
  expect(cleanTurns([{ role: "user", content: "x".repeat(5000) }])![0].content.length).toBe(600);
});

test("el prompt lleva el catálogo con ids y no pide datos personales", () => {
  const s = systemPrompt(products);
  expect(s).toContain("1 | Papa | Verduras | kg | paso 0.5");
  expect(s).toContain("No pidas ni aceptes datos personales");
});
