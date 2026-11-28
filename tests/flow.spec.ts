import { expect, test, type Page } from "@playwright/test";
import { deliveryDates } from "../src/lib/logic";

const date = deliveryDates(new Date(), 1)[0];

async function checkout(page: Page, name: string, phone: string) {
  await page.getByTestId("go-checkout").click();
  await expect(page.getByRole("heading", { name: "Tu pedido" })).toBeVisible();
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Celular (WhatsApp)").fill(phone);
  await page.getByLabel("Dirección, piso y depto").fill("Gorriti 4500, 3° B");
  await page.getByLabel("Zona").selectOption("Palermo");
  await page.getByLabel("Ventana horaria").selectOption({ index: 1 });
  await page.locator("input[name=accept]").check();
  await page.locator("input[name=terms]").check();
  await page.getByTestId("place-order").click();
  await expect(page.getByTestId("order-number")).toBeVisible();
  return (await page.getByTestId("order-number").textContent())!.replace("Pedido ", "").trim();
}

async function adminLogin(page: Page) {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel("Usuario").fill("admin");
  await page.getByLabel("Clave o PIN").fill("test-clave");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: /Pedidos del/ })).toBeVisible();
}

test.describe.serial("circuito completo de un reparto", () => {
  let canastaOrder = "";

  test("el cliente pide la canasta con envío gratis", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("add-canasta").click();
    await expect(page.getByTestId("qty-papa")).toHaveText("1,5 kg");
    await expect(page.getByText("Envío gratis", { exact: true })).toBeVisible();
    canastaOrder = await checkout(page, "Ana Prueba", "11 5555 0001");
    await expect(page.getByText("¡Listo! Recibimos tu pedido.")).toBeVisible();
    await expect(page.getByRole("cell", { name: "Gratis" })).toBeVisible();
    // El carrito se vacía al confirmar.
    await page.goto("/");
    await expect(page.getByTestId("subtotal")).toHaveText("$0");
  });

  test("portada: garantía, catálogo completo y buscador", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /te devolvemos el 100 % de tu dinero/ })).toBeVisible();
    expect(await page.locator("[data-testid^=prod-]").count()).toBeGreaterThan(80);
    await page.getByLabel("Buscar productos").fill("lechu");
    await expect(page.locator("[data-testid^=prod-]")).toHaveCount(5);
    await expect(page.getByTestId("prod-lechuga-morada")).toContainText("planta ≈ 350 g");
    await page.getByLabel("Buscar productos").fill("zzz");
    await expect(page.getByText(/No encontramos/)).toBeVisible();
  });

  test("un pedido chico paga envío", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Agregar Papa", exact: true }).click();
    await page.getByRole("button", { name: "Agregar Papa", exact: true }).click();
    await expect(page.getByText(/Te faltan .* para el envío gratis/)).toBeVisible();
    await checkout(page, "Beto Prueba", "11 5555 0002");
    await expect(page.getByRole("cell", { name: "$4.500" })).toBeVisible();
  });

  test("sin clave no se entra al back office", async ({ page }) => {
    await page.goto("/admin/compras");
    await expect(page).toHaveURL(/\/admin\/login/);
    await page.getByLabel("Usuario").fill("admin");
    await page.getByLabel("Clave o PIN").fill("mal");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByText("Usuario o clave incorrectos.")).toBeVisible();
  });

  test("back office: pedidos, compra por bultos, armado con peso real y entrega", async ({ page }) => {
    await adminLogin(page);
    await page.goto(`/admin?fecha=${date}`);
    await expect(page.getByTestId("stat-orders")).toHaveText("2");
    await expect(page.getByTestId(`row-${canastaOrder}`)).toBeVisible();

    // Sin pago no se arma (FO-§6.3): ninguno de los dos muestra el botón.
    await page.goto(`/admin/armado?fecha=${date}`);
    await expect(page.locator("[data-testid^=unpaid-]")).toHaveCount(2);

    // Se confirma el pago de la canasta tipeando el monto recibido (tiene que coincidir con el total).
    await page.goto(`/admin?fecha=${date}`);
    await page.getByRole("link", { name: canastaOrder }).click();
    const total = (await page.locator("tr.total td.num").textContent())!.trim();
    await page.getByLabel("Monto recibido").fill("1000");
    await page.getByLabel("Número de operación").fill("TRF-0001");
    await page.getByRole("button", { name: "Confirmar pago" }).click();
    await expect(page.getByTestId("transition-error")).toContainText("monto");
    await page.getByLabel("Monto recibido").fill(total);
    await page.getByLabel("Número de operación").fill("TRF-0001");
    await page.getByRole("button", { name: "Confirmar pago" }).click();
    await expect(page.getByTestId("detail-status")).toHaveText("Pagado");

    // Cierre del día: la canasta queda confirmada y el pedido chico sin pagar se cancela.
    await page.goto(`/admin?fecha=${date}`);
    await page.getByRole("button", { name: "Cerrar el día" }).click();
    await expect(page.getByTestId(`status-${canastaOrder}`)).toHaveText("Confirmado");
    await expect(page.getByTestId("stat-orders")).toHaveText("1");

    // Lista de compra: solo lo confirmado. Papa 1,5 kg → 1 bolsa de 18 kg.
    await page.goto(`/admin/compras?fecha=${date}`);
    const papa = page.getByTestId("buy-Papa");
    await expect(papa).toContainText("1,5 kg");
    await expect(papa.getByTestId("bultos")).toHaveText("1");
    const verduras = page.locator("section", { has: page.getByRole("heading", { name: /Puesto verduras/ }) });
    await expect(verduras.getByLabel(/Mensaje para el puestero/)).toHaveValue(/1 × Papa \(bolsa 18 kg\)/);
    // Se acepta lo sugerido y, al volver del mercado, se carga lo recibido (FO §4.1).
    await verduras.getByRole("button", { name: /Aceptar compra/ }).click();
    await expect(page.getByTestId("buy-Papa").getByTestId("accepted")).toBeVisible();
    await page.getByLabel("Recibido de Papa").fill("18");
    await page.getByLabel("Costo de Papa").fill("12.000");
    await page.getByTestId("buy-Papa").getByRole("button", { name: "OK" }).click();
    await expect(page.getByTestId("buy-Papa").getByTestId("received")).toContainText("sobra");

    // Armado en la estación, bolsa por bolsa (FO §4.2). La papa pesó 1,4 kg en vez de 1,5 → $168 a favor del cliente.
    await page.goto(`/admin/armado?fecha=${date}`);
    const bagLinks = await page.getByTestId(`bags-${canastaOrder}`).getByRole("link").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!));
    expect(bagLinks).toHaveLength(3);
    for (const href of bagLinks) {
      await page.goto(href);
      await page.getByRole("button", { name: "Empezar a armar" }).click();
      await expect(page.getByTestId("bag-status")).toHaveText("armando");
      for (;;) {
        const first = page.locator(".st-pendiente").first();
        if (!(await first.count())) break;
        const tid = (await first.getAttribute("data-testid"))!;
        const item = page.getByTestId(tid);
        const weight = item.getByLabel(/^Peso de /);
        if (await weight.count()) {
          const name = (await item.locator("b").first().textContent())!;
          const qty = (await item.locator(".num").first().textContent())!.replace(/\s*kg/, "");
          await weight.fill(name === "Papa" ? "1,4" : qty);
          await item.getByRole("button", { name: "Guardar" }).click();
        } else {
          await item.getByRole("button", { name: /^Listo / }).click();
        }
        await expect(page.getByTestId(tid.replace("st-item-", "st-state-"))).toBeVisible();
      }
      await page.getByRole("button", { name: "Cerrar bolsa" }).click();
      await page.waitForURL(/\/admin\/armado/);
    }
    await page.goto(`/admin/armado?fecha=${date}`);
    const sheet = page.getByTestId(`sheet-${canastaOrder}`);
    await expect(page.getByTestId(`adj-${canastaOrder}`)).toHaveText("−$168");
    await expect(sheet).toContainText("Armado");

    // Etiquetas: una por bolsa. La canasta (12,1 kg de ambiente, tope 12 kg por caja) va en 2 cajas + 1 de frío (FO §3.2).
    await page.goto(`/admin/etiquetas?fecha=${date}`);
    await expect(page.getByTestId(`label-${canastaOrder}`)).toHaveCount(3);

    // Detalle (el QR lleva acá): saldo a favor y marcar entregado.
    await page.goto(`/admin?fecha=${date}`);
    await page.getByRole("link", { name: canastaOrder }).click();
    await expect(page.getByTestId("customer-credit")).toHaveText("$168");
    await page.getByRole("button", { name: "Cargado en el auto" }).click();
    await expect(page.getByTestId("detail-status")).toHaveText("En camino");
    await page.getByRole("button", { name: "Entregado" }).click();
    await expect(page.getByTestId("detail-status")).toHaveText("Entregado");
    await expect(page.getByTestId("history")).toContainText("En camino → Entregado");
  });

  test("CLI-01 rechaza: con el teléfono de otro y sin verificar no se usa su saldo", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("add-canasta").click();
    await checkout(page, "Impostor", "11 5555 0001");
    await expect(page.getByRole("row", { name: /Saldo a favor usado/ })).toHaveCount(0);
  });

  test("CLI-01 permite: el admin verifica el número por WhatsApp", async ({ page }) => {
    await adminLogin(page);
    await page.goto(`/admin?fecha=${date}`);
    await page.getByRole("link", { name: canastaOrder }).click();
    await expect(page.getByRole("heading", { name: /Ana Prueba/ })).toBeVisible();
    await expect(page.getByTestId("customer-credit")).toHaveText("$168");
    await page.getByRole("button", { name: "Verificado por WhatsApp" }).click();
    await expect(page.getByTestId("customer-verified")).toBeVisible();
  });

  test("el saldo a favor se descuenta en el próximo pedido", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("add-canasta").click();
    await checkout(page, "Ana Prueba", "11 5555 0001");
    await expect(page.getByRole("row", { name: /Saldo a favor usado/ })).toContainText("−$168");
  });
});
