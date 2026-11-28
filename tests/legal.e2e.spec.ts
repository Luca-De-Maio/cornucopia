// P06 en el navegador: páginas legales, consentimiento obligatorio, arrepentimiento y estado en vivo.
import { expect, test } from "@playwright/test";

test("FO-§5.0 permite ver desde la portada términos, privacidad y el botón de arrepentimiento", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("boton-arrepentimiento")).toBeVisible();
  for (const [link, heading] of [["Términos", "Términos y condiciones"], ["Privacidad", "Política de privacidad"], ["Botón de arrepentimiento", "Botón de arrepentimiento"]]) {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    // Mientras no haya texto profesional ni datos del responsable, la página lo dice; no se rellena con nada inventado.
    await expect(page.getByTestId("legal-draft")).toContainText("pendiente de revisión profesional");
  }
});

test("FO-§5.0 rechaza confirmar el pedido sin aceptar términos y privacidad, aunque se saltee el navegador", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("add-canasta").click();
  await page.goto("/checkout");
  await page.getByLabel("Nombre").fill("Sin Consentimiento");
  await page.getByLabel("Celular (WhatsApp)").fill("11 7777 0002");
  await page.getByLabel("Dirección, piso y depto").fill("Gorriti 4500");
  await page.getByLabel("Zona").selectOption("Palermo");
  await page.locator("input[name=accept]").check();
  await expect(page.locator("input[name=checkout_key]")).not.toHaveValue("");
  // Se saca el «required» para probar que el servidor también lo exige.
  await page.locator("input[name=terms]").evaluate((el) => el.removeAttribute("required"));
  await page.getByTestId("place-order").click();
  await expect(page.getByText("Tenés que aceptar los términos")).toBeVisible();
  await expect(page).toHaveURL(/\/checkout/);
});

test("DEV-01 permite pedir el arrepentimiento sin login y el admin lo ve en Incidencias", async ({ page }) => {
  await page.goto("/arrepentimiento");
  await page.getByLabel("Número de pedido").fill("V-0001");
  await page.getByLabel("Teléfono con el que hiciste el pedido").fill("11 5555 5555");
  await page.getByRole("button", { name: "Pedir la revocación" }).click();
  const code = (await page.getByTestId("tramite").textContent())!;
  expect(code).toMatch(/^AR-/);
  await page.goto("/admin/login");
  await page.getByLabel("Usuario").fill("admin");
  await page.getByLabel("Clave o PIN").fill("test-clave");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL(/\/admin$/);
  await page.goto("/admin/incidencias");
  await expect(page.getByTestId(`claim-${code}`)).toContainText("arrepentimiento");
});

test("FO-§5.0 permite seguir el pedido en vivo: el link muestra cada estado con su hora", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("add-canasta").click();
  await page.goto("/checkout");
  await page.getByLabel("Nombre").fill("En Vivo");
  await page.getByLabel("Celular (WhatsApp)").fill("11 7777 0003");
  await page.getByLabel("Dirección, piso y depto").fill("Gorriti 4500");
  await page.getByLabel("Zona").selectOption("Palermo");
  await page.locator("input[name=accept]").check();
  await page.locator("input[name=terms]").check();
  await expect(page.locator("input[name=checkout_key]")).not.toHaveValue("");
  await page.getByTestId("place-order").click();
  await page.waitForURL(/\/pedido\/V-\d+\?t=/);
  const link = page.url();
  await expect(page.getByTestId("timeline")).toContainText("Sin pagar");
  await expect(page.getByTestId("final-price")).toContainText("Total a pagar");
  const number = (await page.getByTestId("order-number").textContent())!.replace("Pedido ", "");
  const total = (await page.locator("tr.total td.num").last().textContent())!.trim();
  // El admin confirma el pago en otra pestaña.
  const admin = await page.context().newPage();
  await admin.goto("/admin/login");
  await admin.getByLabel("Usuario").fill("admin");
  await admin.getByLabel("Clave o PIN").fill("test-clave");
  await admin.getByRole("button", { name: "Entrar" }).click();
  await admin.waitForURL(/\/admin$/);
  await admin.getByRole("link", { name: number, exact: true }).click();
  await admin.getByLabel("Monto recibido").fill(total);
  await admin.getByLabel("Número de operación").fill("TRF-LIVE-1");
  await admin.getByRole("button", { name: "Confirmar pago" }).click();
  await expect(admin.getByTestId("detail-status")).toHaveText("Pagado");
  await page.goto(link);
  await expect(page.getByTestId("timeline")).toContainText("Pagado");
  // La línea de tiempo pública no muestra quién hizo cada cambio ni el monto tipeado.
  await expect(page.getByTestId("timeline")).not.toContainText("admin");
  await expect(page.getByTestId("timeline")).not.toContainText("monto");
});
