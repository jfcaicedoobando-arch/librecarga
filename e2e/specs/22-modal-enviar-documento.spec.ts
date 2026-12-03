/**
 * Flujo 22 — Modal "Enviar documento por correo" (rediseño 13.300.17).
 * v13.300.23 — usa data-testid del EmailChipsField.
 */
import { test, expect } from "../fixtures/testBase";
import { internalCreds, loginAs } from "../fixtures/auth";
import { requireFixture } from "../fixtures/requireFixture";

test.describe("Flujo 22 — Modal Enviar documento", () => {
  test("Para y CC usan chips; el usuario logueado aparece bloqueado en CC", async ({ page }) => {
    await loginAs(page, internalCreds());

    await page.goto("/cotizaciones");
    const rows = page.locator("table tbody tr");
    await rows.first().waitFor({ state: "visible", timeout: 20_000 }).catch(() => null);
    requireFixture((await rows.count()) > 0, "Sin cotizaciones sembradas");

    await rows.first().click();
    await expect(page).toHaveURL(/\/cotizaciones\/[0-9a-f-]{36}/i, { timeout: 15_000 });

    await page
      .getByRole("button", { name: /enviar por correo|^reenviar$/i })
      .first()
      .click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(
      dialog.getByRole("heading", { name: /enviar cotizaci[oó]n|reenviar cotizaci[oó]n/i }),
    ).toBeVisible();

    const paraField = dialog.getByLabel(/^destinatarios$/i);
    const ccField = dialog.getByLabel(/^copia cc$/i);
    await expect(paraField).toBeVisible();
    await expect(ccField).toBeVisible();

    // Chip bloqueado del usuario logueado en CC — selector estable.
    const lockedChip = ccField.getByTestId("envio-chip-locked").first();
    await expect(lockedChip).toBeVisible();

    // Toggle contacto → actualiza chips en "Para".
    const contactCheckboxes = dialog.getByRole("checkbox");
    if ((await contactCheckboxes.count()) > 0) {
      const firstCheckbox = contactCheckboxes.first();
      await expect(firstCheckbox).toBeVisible();
      const wasChecked = await firstCheckbox.isChecked();
      const before = await paraField.getByTestId("envio-chip").count();
      if (wasChecked) {
        await firstCheckbox.uncheck();
        await expect
          .poll(() => paraField.getByTestId("envio-chip").count(), { timeout: 3_000 })
          .toBeLessThan(before);
        await firstCheckbox.check();
        await expect
          .poll(() => paraField.getByTestId("envio-chip").count(), { timeout: 3_000 })
          .toBe(before);
      } else {
        await firstCheckbox.check();
        await expect
          .poll(() => paraField.getByTestId("envio-chip").count(), { timeout: 3_000 })
          .toBeGreaterThan(before);
      }
    }

    await dialog.getByRole("button", { name: /cancelar/i }).click();
    await expect(dialog).toBeHidden();
  });
});
