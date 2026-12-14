import { assert, lc, log, out } from "../regresion17/lib.mjs";
const result = lc(`
SELECT id,embarque_id INTO x,y FROM facturas WHERE organization_id=o AND id='83380000-0000-4000-8000-000000000723';
INSERT INTO factura_notas_credito(id,organization_id,factura_id,folio,monto,moneda,tipo_cambio,estado,fecha_emision,conceptos,uuid_fiscal)
VALUES(n,o,x,'LP-NC',23.2,'MXN',1,'Borrador','2026-11-29','[{"cantidad":1,"precio_unitario":20}]',n::text);
UPDATE factura_notas_credito SET estado='Timbrada' WHERE id=n;
${out("ncInicial", "lp_source(o,'sale_credit',n::text,cut)->'allocations'")}
${out("estado", "lp_source(o,'sale_credit',n::text,cut)->'state'")} ${
  out("diagnostico", "lp_source(o,'sale_credit',n::text,cut)->'issue'")
}
UPDATE lp_outbox SET status='pending', payload=lp_source(o,kind,source,cut) WHERE org=o AND status='queued';
${
  out(
    "antesDelCambio",
    "(SELECT jsonb_agg(distinct kind) FROM lp_outbox q WHERE org=o AND payload ? 'allocations' AND payload->'allocations' IS DISTINCT FROM lp_source(o,kind,source,cut)->'allocations' AND payload->'allocations' @> '[{\"reference\":\"ELIMP00724\"}]'::jsonb)",
  )
}
UPDATE embarques SET modo='Aéreo' WHERE id=y;
${out("ncFinal", "lp_source(o,'sale_credit',n::text,cut)->'allocations'")}
${
  out(
    "fuentesCambiadas",
    "(SELECT jsonb_agg(distinct kind) FROM lp_outbox q WHERE org=o AND payload ? 'allocations' AND payload->'allocations' IS DISTINCT FROM lp_source(o,kind,source,cut)->'allocations' AND payload->'allocations' @> '[{\"reference\":\"ELIMP00724\"}]'::jsonb)",
  )
}
${out("actualizados", "(select jsonb_agg(kind) from lp_outbox where org=o and status='queued')")}
${
  out(
    "enCola",
    "(select payload->'allocations' from lp_outbox where org=o and kind='sale_credit' and source=n::text order by version desc limit 1)",
  )
}
`);
assert.equal(result.ncFinal[0].mode, "Aéreo");
assert.ok(result.actualizados.includes("sale_credit"));
for (const kind of result.fuentesCambiadas) assert.ok(result.actualizados.includes(kind), kind);
log("AF-07", { actualizados: result.actualizados });
