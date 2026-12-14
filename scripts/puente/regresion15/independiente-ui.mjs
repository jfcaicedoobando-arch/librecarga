import { runLocal } from "../browser/driver.mjs";
import assert from "node:assert/strict";
await runLocal(async (open) => {
  for (const width of [390, 1440]) {
    const a = await open("lp", "lp-independiente", "/integraciones/librecarga", width);
    await a.page.getByText("Esta integración no está disponible para la empresa seleccionada.").waitFor();
    await a.go("/polizas");
    await a.page.getByText("Caja chica 1", { exact: false }).first().waitFor();
    const llamadas = a.api.filter(([, url]) => url.includes("/lc_") || url.includes("/librecarga"));
    assert.deepEqual(llamadas, []);
    assert.deepEqual(a.errors, []);
    console.log(width, "integración deshabilitada, pólizas visibles, cero consultas de integración");
    await a.close();
  }
});
