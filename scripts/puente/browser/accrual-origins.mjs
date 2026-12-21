/** Historical incomes without an invoice link, plus a synthetic salesperson's payment. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { reviewPair } from "../local-review-pair.mjs";
import { sql } from "../local-docker.mjs";
import { runLocal } from "./driver.mjs";
import { url } from "./apps.mjs";

const sample = JSON.parse(readFileSync(0, "utf8"))
  .items.filter((x) => x.kind === "accrual_income" && x.state === "pending")
  .map(({ d, a, cur }, i) => {
    assert.match(d, /^2026-\d{2}-\d{2}$/);
    assert.ok(["MXN", "USD"].includes(cur) && Number.isFinite(a) && a > 0);
    return { d, a, cur, n: i + 1 };
  });
assert.ok(sample.length);
const { company, org, adminId, check, cutoff, rpc } =
  await reviewPair("support_");
const ship = randomUUID(),
  client = randomUUID(),
  bank = randomUUID(),
  sale = randomUUID(),
  pay = randomUUID();
await check("connect", { code: await rpc("lc_issue_code"), cutoff });
sql(
  "lc",
  `BEGIN; SET LOCAL ROLE postgres;
  INSERT INTO clientes(id,organization_id,nombre,email) VALUES('${client}','${org}','Cliente','qa@example.test');
  INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES('${ship}','${org}','${client}','ELIMP${Math.floor(10000 + Math.random() * 89999)}','Marítimo','Importación','Confirmado',18.5);
  INSERT INTO conceptos_venta(organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,estado_facturacion,created_at)
    SELECT '${org}','${ship}','Sin vínculo '||n,1,a,a,cur::moneda,'facturado',d+time '15:00'
    FROM jsonb_to_recordset('${JSON.stringify(sample)}'::jsonb) x(n int,d date,a numeric,cur text);
  INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES('${bank}','${org}','Banco local','BBVA','MXN',0,'2026-01-01');
  INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
    moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES('${sale}','${org}','${client}','Cliente','COM-TEST','${ship}','2026-11-01','2026-11-30','MXN',100,0,100,'Borrador','PPD');
  INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES('${sale}','${org}','${ship}','Prueba',1,100,100,'MXN');
  UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id='${sale}';
  INSERT INTO pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,cuenta_bancaria_id)
    VALUES('${pay}','${org}','${sale}','2026-11-03',100,'MXN',1,100,'Transferencia','${bank}');
  INSERT INTO comisiones_devengadas(organization_id,pago_factura_id,factura_id,embarque_id,vendedora_id,comision_mxn,created_at)
    VALUES('${org}','${pay}','${sale}','${ship}','${adminId}',5,'2026-11-03 15:00Z')
    ON CONFLICT(pago_factura_id) DO UPDATE SET vendedora_id=excluded.vendedora_id,embarque_id=excluded.embarque_id,comision_mxn=5;
COMMIT;`,
);
const pending = () =>
  +sql(
    "lp",
    `SELECT count(*) FROM lc_proposals WHERE company_id='${company}' AND
   ((kind='accrual_income' AND status='blocked') OR (kind='commission' AND status='pending'))`,
  );
await check("seed", { historyMonth: null, cutoff });
await check("resume", { historyMonth: null, cutoff });
for (let i = 0; i < 12 && pending() < sample.length + 1; i++) {
  const result = await check("sync");
  assert.equal(result.failed, 0);
}
await check("pause");
assert.equal(pending(), sample.length + 1);
const fee = JSON.parse(
  sql(
    "lp",
    `SELECT json_build_object('source',source,'payment',data->>'paymentId') FROM lc_proposals
   WHERE company_id='${company}' AND kind='commission'`,
  ),
);
assert.equal(fee.payment, pay);
const inspection = await check("shipment", {id:ship});
assert.equal(inspection.linked,true);
assert.equal(inspection.events.filter(e=>e.kind==="accrual_income" && e.issue).length,sample.length);
assert.ok(inspection.events.some(e=>e.kind==="commission" && e.source===fee.source));
assert.equal((await check("shipment",{id:randomUUID()})).events.length,0);
const button = (p, name) => p.getByRole("button", { name, exact: true });
await runLocal(async (open) => {
  const { page, errors } = await open(
    "lp",
    "lp-" + company,
    "/integraciones/librecarga",
  );
  await button(page, "Por causa").click();
  for (const cause of ["invoice", "map:role:commission_payable"]) {
    const group = page.locator('li[data-cause="' + cause + '"]');
    await button(group, "Revisar ejemplo").click();
    await button(page, "Ver soporte").click();
    if (cause === "invoice") {
      await page
        .getByText(sample.length + " de " + sample.length + " casos")
        .waitFor();
      assert.ok(
        await button(page, "Previsualizar contabilización").isDisabled(),
      );
    }
    const dest = new URL(
      await page
        .getByRole("link", { name: "Abrir en LibreCarga" })
        .getAttribute("href"),
    );
    assert.equal(dest.origin, url("lc"));
    const lc = await open("lc", "lc-" + company, dest.pathname + dest.search);
    const origin = lc.page.getByRole("region", {
      name: "Movimiento de origen",
    });
    const link = (name) =>
      origin.getByRole("link", { name }).getAttribute("href");
    assert.equal(
      await link(/ELIMP/),
      "/embarques/" + ship + "?tab=facturacion",
    );
    if (cause !== "invoice") {
      const shipment = await open("lc","lc-"+company,"/embarques/"+ship+"?tab=conciliacion");
      const panel = shipment.page.getByRole("region",{name:"Expediente contable"});
      await panel.getByRole("button",{name:"Actualizar expediente"}).waitFor();
      await panel.getByRole("link",{name:"Ver envío y soporte"}).first().waitFor();
      assert.deepEqual(shipment.errors,[]);
      await shipment.close();
      const invoice = await open("lc","lc-"+company,"/facturacion/"+sale);
      await invoice.page.getByRole("region",{name:"Estado contable en LibrePaq"}).waitFor();
      assert.deepEqual(invoice.errors,[]);
      await invoice.close();
      assert.equal(
        await link("Abrir factura del cobro"),
        "/facturacion/" + sale,
      );
      assert.equal(
        await link("Revisar comisión"),
        "/comisiones?origen=" + fee.source,
      );
      await origin.getByRole("link", { name: "Revisar comisión" }).click();
      await lc.page
        .getByText("Comisión de origen", { exact: false })
        .first()
        .waitFor();
    }
    assert.deepEqual(lc.errors, []);
    await lc.close();
    await button(page, "Volver a las causas").click();
  }
  assert.deepEqual(errors, []);
});
assert.equal(
  sql("lp", `SELECT count(*) FROM polizas WHERE company_id='${company}'`),
  "0",
);
console.log(
  "Ingresos sin vínculo",
  sample.length,
  "y comisión de control rastreada a factura y cobro. Cero pólizas.",
);
