// P09 en el navegador: el cliente suma productos desde su link y en la ruta va como una sola parada.
import { expect, test } from "@playwright/test";

test("AGR-01 permite al cliente sumar productos desde el link de un pedido pagado", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("add-canasta").click();
  await page.goto("/checkout");
  await page.getByLabel("Nombre").fill("Suma Productos");
  await page.getByLabel("Celular (WhatsApp)").fill("11 7777 0005");
  await page.getByLabel("Dirección, piso y depto").fill("Gorriti 4500");
  await page.getByLabel("Zona").selectOption("Palermo");
  await page.locator("input[name=accept]").check();
  await page.locator("input[name=terms]").check();
  await expect(page.locator("input[name=checkout_key]")).not.toHaveValue("");
  await page.getByTestId("place-order").click();
  await page.waitForURL(/\/pedido\/V-\d+\?t=/);
  const link = page.url();
  const number = (await page.getByTestId("order-number").textContent())!.replace("Pedido ", "");
  await expect(page.getByTestId("addon-link")).toHaveCount(0); // sin pagar no aparece

  const admin = await page.context().newPage();
  await admin.goto("/admin/login");
  await admin.getByLabel("Usuario").fill("admin");
  await admin.getByLabel("Clave o PIN").fill("test-clave");
  await admin.getByRole("button", { name: "Entrar" }).click();
  await admin.waitForURL(/\/admin$/);
  await admin.getByRole("link", { name: number, exact: true }).click();
  const total = (await admin.locator("tr.total td.num").first().textContent())!.trim();
  await admin.getByLabel("Monto recibido").fill(total);
  await admin.getByLabel("Número de operación").fill("TRF-AGR-1");
  await admin.getByRole("button", { name: "Confirmar pago" }).click();
  await expect(admin.getByTestId("detail-status")).toHaveText("Pagado");

  await page.goto(link);
  await page.getByTestId("addon-link").click();
  await page.getByLabel("Cantidad de Papa", { exact: true }).fill("1");
  await page.getByTestId("addon-submit").click();
  await page.waitForURL(new RegExp(`/pedido/${number}-A1\\?t=`));
  await expect(page.getByTestId("addon-of")).toBeVisible();
  await page.goto(link);
  await expect(page.getByTestId("addons")).toContainText(`${number}-A1`);

  // En la ruta es la misma parada: el agregado aparece dentro de la fila del original.
  await admin.goto("/admin/ruta");
  await expect(admin.getByTestId(`route-addon-${number}-A1`)).toBeVisible();
  // Se cancela todo para no dejar pedidos de más en la fecha de otros tests.
  await admin.goto("/admin");
  await admin.getByRole("link", { name: number, exact: true }).click();
  await admin.getByLabel("Motivo: Cancelar y reintegrar").fill("prueba de agregados");
  await admin.getByRole("button", { name: "Cancelar y reintegrar" }).click();
  await expect(admin.getByTestId("detail-status")).toHaveText("Cancelado");
  await expect(admin.getByTestId(`child-${number}-A1`)).toContainText("Cancelado");
});
