// P07 en el navegador: bandeja de avisos y comprobante obligatorio.
import { expect, test } from "@playwright/test";

test("DIF-03 permite ver el aviso listo en la bandeja y descartarlo sin enviarlo", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("add-canasta").click();
  await page.goto("/checkout");
  await page.getByLabel("Nombre").fill("Con Aviso");
  await page.getByLabel("Celular (WhatsApp)").fill("11 7777 0004");
  await page.getByLabel("Dirección, piso y depto").fill("Gorriti 4500");
  await page.getByLabel("Zona").selectOption("Palermo");
  await page.locator("input[name=accept]").check();
  await page.locator("input[name=terms]").check();
  await expect(page.locator("input[name=checkout_key]")).not.toHaveValue("");
  await page.getByTestId("place-order").click();
  await page.waitForURL(/\/pedido\/V-\d+\?t=/);
  const number = (await page.getByTestId("order-number").textContent())!.replace("Pedido ", "");

  await page.goto("/admin/login");
  await page.getByLabel("Usuario").fill("admin");
  await page.getByLabel("Clave o PIN").fill("test-clave");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL(/\/admin$/);
  await page.goto("/admin/avisos");
  await expect(page.getByTestId("unpaid-list")).toContainText(number);
  const card = page.getByTestId(`notice-${number}-creado`);
  await expect(card.getByRole("textbox")).toHaveValue(new RegExp(`recibimos tu pedido ${number}`));
  await card.getByRole("button", { name: "Descartar" }).click();
  await expect(page.getByTestId(`notice-${number}-creado`)).toHaveCount(0);

  // Se cancela para no dejar un pedido de más en la fecha que usa flow.spec.ts. Cancelar un impago avisa al cliente.
  await page.getByTestId("unpaid-list").getByRole("link", { name: number }).click();
  await page.getByLabel("Motivo: Cancelar (sin pago)").fill("prueba de avisos");
  await page.getByRole("button", { name: "Cancelar (sin pago)" }).click();
  await expect(page.getByTestId("detail-status")).toHaveText("Cancelado");
  await expect(page.getByTestId("notice")).toContainText("Motivo: prueba de avisos");
});
