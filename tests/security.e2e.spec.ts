// P05 por HTTP: encabezados de seguridad, job protegido y doble clic en el checkout.
import { expect, test } from "@playwright/test";

test("FO-§6.5 permite cargar la tienda con encabezados que no filtran el token del link", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("FO-§8.0 rechaza el job de cierre sin el secreto y permite con él, sin datos personales", async ({ request }) => {
  expect((await request.get("/api/jobs/cierre")).status()).toBe(404);
  expect((await request.post("/api/jobs/cierre", { headers: { authorization: "Bearer otro-secreto-cualquiera" } })).status()).toBe(404);
  const ok = await request.post("/api/jobs/cierre", { headers: { authorization: "Bearer test-cron-secreto-0123" } });
  expect(ok.status()).toBe(200);
  const body = await ok.json();
  expect(Object.keys(body).sort()).toEqual(["cancelados", "confirmados", "fechas", "vencidos"]);
  expect(JSON.stringify(body)).not.toMatch(/\d{8,}|Gorriti|token/);
});

test("FO-§6.6 permite apretar dos veces «Confirmar pedido» y queda un solo pedido", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("add-canasta").click();
  await page.goto("/checkout");
  await page.getByLabel("Nombre").fill("Doble Clic");
  await page.getByLabel("Celular (WhatsApp)").fill("11 7777 0001");
  await page.getByLabel("Dirección, piso y depto").fill("Gorriti 4500");
  await page.getByLabel("Zona").selectOption("Palermo");
  await page.getByLabel("Reemplazar por uno parecido").check();
  await page.locator("input[name=accept]").check();
  await page.locator("input[name=terms]").check();
  const key = await page.locator("input[name=checkout_key]").inputValue();
  expect(key).toMatch(/^[0-9a-f-]{36}$/);
  // Dos envíos del mismo formulario (lo que pasa con un doble toque o una red lenta).
  await page.evaluate(() => {
    const f = document.querySelector("form") as HTMLFormElement;
    f.requestSubmit();
    f.requestSubmit();
  });
  await page.waitForURL(/\/pedido\/V-\d+\?t=/);
  await expect(page.getByTestId("substitution")).toContainText("Reemplazar");
  await expect(page.getByTestId("expires")).toBeVisible();
  const number = (await page.getByTestId("order-number").textContent())!.replace("Pedido ", "");
  // En el back office aparece una sola vez.
  await page.goto("/admin/login");
  await page.getByLabel("Usuario").fill("admin");
  await page.getByLabel("Clave o PIN").fill("test-clave");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL(/\/admin$/);
  // La fecha que muestra el índice por defecto es la primera de entrega, la misma que el checkout elige por defecto.
  await expect(page.getByRole("link", { name: number, exact: true })).toHaveCount(1);
  await expect(page.getByText("Doble Clic")).toHaveCount(1);
});
