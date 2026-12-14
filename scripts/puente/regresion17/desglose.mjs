import { assert, co, db, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
import { allocate } from "../../../../LibrePaq/src/lib/librecarga/distribucion.ts";
const { ctx, seed } = mappings([]);
for (const amt of [0.01, 0.02, 5, 10]) {
  const part = amt < 1 ? 1000 : 1;
  const a = lc(`
 INSERT INTO conceptos_costo(organization_id,embarque_id,proveedor_id,concepto,monto,moneda)
 VALUES(o,'83380000-0000-4000-8000-000000000825',s,'Gasto principal',2000-${part},'USD') RETURNING id INTO x;
 INSERT INTO conceptos_costo(organization_id,embarque_id,proveedor_id,concepto,monto,moneda)
 VALUES(o,'83380000-0000-4000-8000-000000000722',s,'Gasto menor',${part},'USD') RETURNING id INTO y;
 INSERT INTO proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto,cantidad)
 VALUES(o,d,x,2000-${part},1),(o,d,y,${part},1);
 INSERT INTO proveedor_notas_credito(organization_id,proveedor_factura_id,folio_nc,fecha,monto,subtotal,tipo_cambio,tipo_cambio_mxn,moneda)
 VALUES(o,d,'WFNC','2026-11-25',${amt},${amt},18.5,18.5,'USD') RETURNING id INTO x;
 SET LOCAL ROLE authenticated;
 UPDATE proveedor_notas_credito SET estado='Aprobada',aprobada_at=now() WHERE id=x;
 UPDATE proveedor_notas_credito SET estado='Aplicada' WHERE id=x;
 RESET ROLE;
 ${out("id", "x")} ${out("nc", "lp_source(o,'purchase_credit',x::text,cut)")}`);
  const e = event("purchase_credit", a.id, a.nc);
  const context = structuredClone(ctx);
  for (const a of e.data.allocations) {
    context.mappings.push({ company_id: co, key: "shipment:" + a.shipmentId, segment_id: "pc_extranjero_mar827" });
  }
  const total = Math.round(amt * 1850) / 100;
  const result = allocate({ cargo: 0, abono: total }, e, context).map((r) => r.abono);
  assert.ok(a.nc.allocations.every((r) => r.amount > 0));
  assert.equal(Math.round(a.nc.allocations.reduce((n, r) => n + r.amount, 0) * 100), Math.round(amt * 100));
  assert.equal(Math.round(result.reduce((n, x) => n + x, 0) * 100), Math.round(total * 100));
  log("A15", {
    amt,
    part,
    cargos: a.nc.allocations.map((r) => r.amount),
    estado: a.nc.state,
    diagnostico: a.nc.issue,
    resultado: result,
  });
}
