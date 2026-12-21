import { runLocal } from "../browser/driver.mjs";
import assert from "node:assert/strict";
await runLocal(async (open) => {
  for (const width of [1440, 390]) {
    const app = await open("lc", "lc-admin", "/contabilidad/librepaq", width);
    const p = app.page;
    const tab = (n) => p.getByRole("tab", { name: n, exact: true });
    const next = p.getByRole("button", { name: "Siguiente", exact: true });
    await tab("Historial").click();
    const [r] = await Promise.all([
      p.waitForResponse((r) =>
        r.url().endsWith("librepaq-sync") && r.request().postDataJSON()?.historyPage === 1
      ),
      next.click(),
    ]);
    assert.equal(r.status(), 200);
    const rows = await r.json();
    assert.ok(rows.history.length > 0);
    assert.equal(r.request().postDataJSON().page, 0);
    await tab("Movimientos").click();
    await tab("Historial").click();
    await p.getByText(/Página 2 de/).waitFor();
    await p.route("**/functions/v1/librepaq-sync", (route) => {
      const payload = route.request().postDataJSON();
      if (payload.historyPage === 2) return route.fulfill({ status: 503, json: { error: "Error temporal" } });
      return route.continue();
    });
    await next.click();
    await p.getByRole("button", { name: "Primera página" }).click();
    await p.getByText(/Página 1 de/).waitFor();
    // Tras el error se conservan todas las secciones y la pestaña activa.
    const sections = ["Configuración", "Equivalencias", "Movimientos", "Excepciones", "Historial", "Conciliación"];
    assert.equal(await p.getByRole("tab").count(), sections.length);
    for (const name of sections) {
      assert.equal(await tab(name).count(), 1, name);
      assert.equal(await tab(name).getAttribute("aria-selected"), String(name === "Historial"), name);
    }
    await p.unroute("**/functions/v1/librepaq-sync");
    // Mismo contrato, cuatro páginas en un lado y exactamente una en el otro.
    for (const history of [false, true]) {
      const calls = [];
      await p.route("**/functions/v1/librepaq-sync", async (route) => {
        const payload = route.request().postDataJSON();
        if (payload.action !== "status") return route.continue();
        calls.push([payload.page, payload.historyPage]);
        return route.fulfill({ status: 200, json: {
          ...rows, total: history ? 1 : 153, historyTotal: history ? 153 : 1,
        } });
      });
      await p.reload();
      await tab(history ? "Historial" : "Movimientos").click();
      for (let index = 1; index <= 4; index++) {
        if (index > 1) await next.click();
        await p.getByText(new RegExp("Página " + index + " de 4")).waitFor();
        assert.deepEqual(calls.at(-1), history ? [0, index - 1] : [index - 1, 0]);
      }
      assert.equal(await next.isDisabled(), true);
      await tab(history ? "Movimientos" : "Historial").click();
      await next.waitFor({ state: "hidden" });
      await p.unroute("**/functions/v1/librepaq-sync");
    }
    console.log("AF-12", width);
    await app.close();
  }
});
