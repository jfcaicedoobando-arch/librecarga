import { runLocal } from "../browser/driver.mjs";
import assert from "node:assert/strict";
import { out } from "../browser/apps.mjs";
import path from "node:path";
await runLocal(async (open) => {
  for (const width of [1440, 390]) {
    const lp = await open("lp", "lp-contador", "/integraciones/librecarga", width);
    const p = lp.page;
    const r = {
      shipment_id: "83380000-0000-4000-8000-000000000722",
      reference: "ELIMP00724",
      mode: "Marítimo",
      ejercicio: 2026,
      periodo: 11,
    };
    const rows = [
      { ...r, business_segment_id: "pc_extranjero_mar827", revenue: 100, costs: 20, profit: 80 },
      { ...r, business_segment_id: "pc_ui_e2e_mar", revenue: 75, costs: 25, profit: 50 },
      { ...r, business_segment_id: null, revenue: 1234567.89, costs: 1234000, profit: 567.89 },
    ];
    await p.route(
      "**/rest/v1/lc_profit*",
      (rt) => rt.fulfill({ status: 200, headers: { "Content-Range": "0-2/3" }, json: rows }),
    );
    const button = p.getByRole("button", { name: "Rentabilidad", exact: true });
    await button.focus();
    await p.keyboard.press("Enter");
    const visible = p.getByRole(width === 390 ? "list" : "region", { name: "Rentabilidad por embarque y segmento" });
    await visible.getByText("ELIMP00724").nth(1).waitFor();
    const table = await visible.innerText();
    assert.match(table, /Segmento/);
    assert.match(table, /EXT827/);
    assert.match(table, /LC-E2E-MAR/);
    assert.match(table, /Sin asignar/);
    assert.match(table, /567\.89/);
    if (width === 390) {
      assert.equal(await visible.locator("li").count(), 3);
      assert.equal(await visible.locator("dd").count(), 9);
      assert.match(table, /80\.00/);
      assert.match(table, /50\.00/);
      assert.ok(await visible.evaluate(el => el.scrollWidth <= el.clientWidth));
    } else {
      const metrics = await p.locator("table").last().evaluate((t) => {
        const el = t.parentElement, cells = [...t.tBodies[0].rows[0].cells];
        const box = (c) => {
          const r = document.createRange();
          r.selectNodeContents(c);
          return r.getBoundingClientRect();
        };
        return {
          ancho: el.clientWidth,
          necesita: el.scrollWidth,
          separacion: cells.slice(1).map((c, i) => Math.round(box(c).left - box(cells[i]).right)),
        };
      });
      assert.ok(metrics.separacion.every((x) => x >= 12));
    }
    await p.screenshot({ path: path.join(out, "af15-segmentos-" + width + ".png") });
    console.log("AF-13 AF-15", width);
    await lp.close();
  }
});
