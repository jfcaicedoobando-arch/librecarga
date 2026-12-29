import { expect, test } from "@playwright/test";

test("Los cuatro patrones comparten teclado, anchura y contexto de retorno", async ({ page }) => {
  await page.goto("/e2e/visual/index.html?finanzas");
  const buscar = page.getByLabel("Buscar folio");
  const volver = page.getByRole("button", { name: "Volver a abonos" });
  const fila = page.getByRole("button", { name: /F121/ });
  for (const width of [320, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 1280 ? 640 : 844 });
    await buscar.fill("F121");
    await fila.press("Enter");
    await expect(page.getByRole("region", { name: /Remesa/ })).toBeFocused();
    const ancho = await page.getByLabel("Aviso del cliente").evaluate(el => el.getBoundingClientRect().width);
    if (width === 390) expect(ancho).toBeGreaterThanOrEqual(340);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width < 1280) {
      await expect(fila).toBeHidden();
      await volver.press("Enter");
      await expect(fila).toBeFocused();
    } else {
      await expect(volver).toBeHidden();
      await expect(fila).toHaveAttribute("aria-current", "true");
    }
    await expect(buscar).toHaveValue("F121");
  }
  await buscar.fill("sin folio");
  await expect(page.getByText("Sin resultados para este folio.")).toBeVisible();
  await buscar.clear();
  await page.getByRole("button", { name: /Lote 7/ }).click();
  await expect(page.getByText("USD 0.50", { exact: true })).toBeVisible();
  await expect(page.getByText("USD 0.00", { exact: true })).toBeVisible();
});
