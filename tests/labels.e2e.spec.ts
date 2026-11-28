// P10 en el navegador: QR de bolsa sin datos, /b/<código> con sesión y 404 sin sesión.
import { expect, test } from "@playwright/test";

test.describe.serial("etiquetas de bolsa", () => {
  let bagUrl = "";
  test("FO-§6.7 permite etiquetas sin teléfono ni monto, con QR que solo lleva el código", async ({ page }) => {
    await page.goto("/admin/login");
    await page.getByLabel("Usuario").fill("admin");
    await page.getByLabel("Clave o PIN").fill("test-clave");
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL(/\/admin$/);
    // Buscar una fecha con bolsas: la del circuito completo (flow.spec.ts corre antes).
    await page.goto("/admin/etiquetas");
    const label = page.locator("[data-testid^=label-V-]").first();
    await expect(label).toBeVisible();
    const text = await label.innerText();
    expect(text).not.toMatch(/\$/);
    expect(text).not.toMatch(/11\s?\d{4}\s?\d{4}/);
    await expect(label.getByTestId("label-contents")).not.toBeEmpty();
    const code = (await label.locator(".qr .num").textContent())!.replace("-", "");
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    bagUrl = `/b/${code}`;
    await page.goto(bagUrl);
    await expect(page.getByTestId("bag-title")).toBeVisible();
    await expect(page.getByTestId("bag-items")).not.toBeEmpty();
    expect(await page.locator("main").innerText()).not.toMatch(/\$/);
  });

  test("FO-§6.7 rechaza abrir la bolsa sin sesión: 404, igual que un código que no existe", async ({ request }) => {
    expect(bagUrl).not.toBe("");
    expect((await request.get(bagUrl)).status()).toBe(404);
    expect((await request.get("/b/ZZZZZZ")).status()).toBe(404);
  });
});
