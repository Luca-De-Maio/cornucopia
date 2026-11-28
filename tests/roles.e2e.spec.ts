// P03 en el navegador: login por usuario, permisos por rol en páginas, revocación de sesión.
// Corre después de flow.spec.ts (orden alfabético), así hay pedidos con datos de clientes en la base.
import { expect, test, type Page } from "@playwright/test";

async function loginAs(page: Page, user: string, secret: string, ok = true) {
  await page.goto("/admin/login");
  await page.getByLabel("Usuario").fill(user);
  await page.getByLabel("Clave o PIN").fill(secret);
  await page.getByRole("button", { name: "Entrar" }).click();
  if (ok) await page.waitForURL((u) => !u.pathname.endsWith("/login"));
}

test.describe.serial("roles del back office", () => {
  test("FO-§6.8 permite al admin crear un armador con PIN y un repartidor", async ({ page }) => {
    await loginAs(page, "admin", "test-clave");
    await page.goto("/admin/equipo");
    for (const [name, login, role, pin] of [["Armadora", "armadora", "armador", "246810"], ["Repartidor", "repartidor", "repartidor", "135791"]]) {
      await page.getByLabel("Nombre").fill(name);
      await page.getByLabel("Usuario").fill(login);
      await page.getByLabel("Rol").selectOption(role);
      await page.getByLabel(/^Clave/).fill("clave-de-prueba-1");
      await page.getByLabel(/PIN/).fill(pin);
      await page.getByRole("button", { name: "Crear usuario" }).click();
      await expect(page.getByTestId(`staff-${login}`)).toBeVisible();
    }
  });

  test("FO-§6.10 rechaza que el armador vea pedidos, precios o datos del cliente", async ({ page }) => {
    await loginAs(page, "armadora", "246810");
    await expect(page).toHaveURL(/\/admin\/armado/);
    await expect(page.getByTestId("whoami")).toContainText("Armador");
    await expect(page.getByRole("link", { name: "Pedidos" })).toHaveCount(0);
    await expect(page.locator("[data-testid^=sheet-]").first()).toBeVisible();
    const text = await page.locator("main").innerText();
    for (const secret of ["Ana Prueba", "Impostor", "5555", "Gorriti", "$"]) expect(text).not.toContain(secret);
    // Ni siquiera en el HTML que viaja al navegador.
    const html = await page.content();
    for (const secret of ["Ana Prueba", "Impostor", "11 5555", "Gorriti"]) expect(html).not.toContain(secret);
    for (const url of ["/admin", "/admin/productos", "/admin/equipo", "/admin/ruta", "/admin/compras"]) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(404);
    }
  });

  test("FO-§6.10 permite al repartidor solo la ruta, sin pedidos sin pagar", async ({ page }) => {
    await loginAs(page, "repartidor", "135791");
    await expect(page).toHaveURL(/\/admin\/ruta/);
    expect((await page.goto("/admin/armado"))?.status()).toBe(404);
    expect((await page.goto("/admin/pedidos/1"))?.status()).toBe(404);
    await page.goto("/admin/ruta");
    await expect(page.getByLabel(/Parada de/)).toHaveCount(0); // no edita el orden de la ruta
  });

  test("FO-§6.9 rechaza reusar la cookie después de salir o la cookie fija vieja", async ({ page, context, baseURL }) => {
    await loginAs(page, "admin", "test-clave");
    await expect(page.getByTestId("whoami")).toContainText("Admin");
    const cookie = (await context.cookies()).find((c) => c.name === "verdu_session")!;
    await page.getByRole("button", { name: "Salir" }).click();
    await expect(page).toHaveURL(/\/admin\/login/);
    await context.addCookies([{ ...cookie }]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login/);
    // La cookie de la versión anterior (hash fijo de la clave) ya no abre nada.
    const crypto = await import("node:crypto");
    const old = crypto.createHash("sha256").update("verdu:test-clave").digest("hex");
    await context.clearCookies();
    await context.addCookies([{ name: "verdu_admin", value: old, url: baseURL! }]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("FO-§6.8 rechaza con el mismo mensaje un usuario inexistente y una clave mala", async ({ page }) => {
    await loginAs(page, "nadie", "lo-que-sea-1", false);
    await expect(page.getByText("Usuario o clave incorrectos.")).toBeVisible();
    await loginAs(page, "admin", "clave-mala-1", false);
    await expect(page.getByText("Usuario o clave incorrectos.")).toBeVisible();
  });
});
