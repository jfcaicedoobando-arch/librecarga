import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort("blockedbyclient"));
  await page.goto("/e2e/visual/calendarios/index.html");
});

test("El calendario respeta el corte y muestra advertencias en ambos formatos de fecha", async ({ page }, info) => {
  const pago = page.getByLabel("Fecha de pago", { exact: true });
  const entrega = page.getByLabel("Fecha de entrega", { exact: true });
  await expect(pago).toHaveAccessibleDescription(/inhábil.*sábado/i);
  await expect(entrega).toHaveAccessibleDescription(/inhábil.*sábado/i);
  await expect(page.getByRole("button", { name: "Calendario de corte" })).toBeDisabled();
  await pago.press("F4");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Elegir el mes" })).toHaveValue("9");
  await expect(dialog.getByRole("combobox", { name: "Elegir el año" })).toHaveValue("2026");
  await expect(dialog.getByRole("button", { name: /\b7 de octubre de 2026/ }).first()).toBeDisabled();
  await expect(dialog).toBeInViewport({ ratio: 0.99 });
  await info.attach("calendario", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  await dialog.getByRole("button", { name: /12 de octubre de 2026/ }).click();
  await expect(pago).toHaveValue("12/10/2026");
  await expect(pago).not.toHaveAccessibleDescription(/inhábil/i);
  await entrega.press("Alt+ArrowDown");
  await expect(dialog.getByRole("grid", { name: "octubre 2026" })).toBeVisible();
  await expect(dialog.getByLabel("Hora", { exact: true })).toHaveValue("13:45");
  await dialog.getByRole("button", { name: /13 de octubre de 2026/ }).click();
  await expect(entrega).toHaveValue("13/10/2026 13:45");
});

test("El aviso cabe a 360 px y permite cerrar con el teclado", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole("button", { name: "Mostrar aviso" }).click();
  const notice = page.locator('[data-sonner-toast][data-type="warning"]');
  await expect(notice).toContainText("Verifica la fecha");
  await expect(notice).toBeInViewport({ ratio: 0.99 });
  await expect(notice.getByRole("button", { name: "Ver detalles" })).toBeVisible();
  const close = notice.getByRole("button", { name: "Cerrar notificación" });
  await expect(close).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await info.attach("aviso", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  await close.press("Enter");
  await expect(notice).toHaveCount(0);
});
