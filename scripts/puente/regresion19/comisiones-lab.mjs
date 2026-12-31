// Datos de los recorridos COM-01 y A07. Cada consulta vive en la transacción
// con rollback de ventas/lab.mjs, sin reutilizar cobros del REP cancelado.
import assert from "node:assert/strict";
import {
  co,
  db,
  event,
  ingest,
  lp,
  mappings,
  org,
  out,
  plan,
  review,
} from "../regresion17/lib.mjs";
import { getSource } from "../../../supabase/functions/librepaq-sync/sources.ts";

const bank = "83380000-0000-4000-8000-000000000731";
const newId = () => crypto.randomUUID();
const setup = `
CREATE TEMP TABLE casos(rubro text, fuente text, datos jsonb, en_cola boolean);
CREATE TEMP TABLE soporte(rubro text, extra boolean, origen text, PRIMARY KEY(rubro,extra));
DO $$ DECLARE
 operador uuid; br uuid:=gen_random_uuid(); pago uuid:=gen_random_uuid();
 v uuid:=gen_random_uuid(); ef uuid:=gen_random_uuid(); sale uuid:=gen_random_uuid();
 fp uuid; dev uuid; broker_fee uuid; ship uuid; x record;
BEGIN
 SELECT user_id INTO STRICT operador FROM organization_members WHERE organization_id='${org}' AND role='admin_org';
 INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,embarque_id,
    fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,metodo_pago)
 SELECT sale,organization_id,cliente_id,cliente_nombre,rfc_cliente,'COM-WF',embarque_id,
    '2026-11-10','2026-12-10','MXN',18000,0,18000,'Borrador','PPD'
 FROM facturas WHERE organization_id='${org}' AND id='83380000-0000-4000-8000-000000000723'
 RETURNING embarque_id INTO STRICT ship;
 INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva)
 VALUES(sale,'${org}',ship,'Flete',1,18000,18000,'MXN','no_objeto');
 UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=sale;
 INSERT INTO crm_brokers(id,organization_id,nombre,email,comision_pct) VALUES(br,'${org}','Broker WF',br||'@example.test',10);
 INSERT INTO liquidaciones_broker(id,organization_id,broker_id,periodo,total_mxn,aprobada_at,aprobada_por) VALUES(pago,'${org}',br,'2026-11',500,now(),operador);
 INSERT INTO liquidaciones_comision(id,organization_id,vendedora_id,periodo,total_mxn,aprobada_at,aprobada_por)
 VALUES(v,'${org}',operador,'2026-11',300,now(),operador),(ef,'${org}',operador,'2026-10',200,now(),operador);

 -- Tres cobros para liquidar y dos testigos aún por pagar: mismo importe y
 -- beneficiario, pero distinto devengo para aislar la reutilización del SPEI.
 FOR x IN SELECT * FROM (VALUES
   ('vendedor-transferencia',v,300,false,1),('vendedor-efectivo',ef,200,false,2),('broker',pago,500,false,3),
   ('vendedor-transferencia',NULL,300,true,4),('broker',NULL,500,true,5)
 ) AS t(rubro,settlement,amount,extra,n) LOOP
   fp:=gen_random_uuid();
   INSERT INTO pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
      monto_aplicado_factura,forma_pago,cuenta_bancaria_id,referencia)
   VALUES(fp,'${org}',sale,date '2026-11-10'+x.n,x.amount*10,'MXN',1,x.amount*10,'Transferencia','${bank}','QA-COM-'||x.n);
   INSERT INTO comisiones_devengadas(organization_id,pago_factura_id,factura_id,embarque_id,
     vendedora_id,comision_mxn,created_at)
   VALUES('${org}',fp,sale,ship,operador,0,'2026-11-20 12:00Z')
   ON CONFLICT(pago_factura_id) DO UPDATE SET vendedora_id=operador,embarque_id=ship,
     comision_mxn=0,created_at='2026-11-20 12:00Z' RETURNING id INTO dev;
   IF x.rubro='broker' THEN
     INSERT INTO comisiones_broker(organization_id,comision_devengada_id,pago_factura_id,factura_id,
        embarque_id,broker_id,estado,liquidacion_id,comision_mxn,created_at)
     VALUES('${org}',dev,fp,sale,ship,br,
       CASE WHEN x.extra THEN 'Devengada' ELSE 'Liquidada' END::estado_comision,x.settlement,x.amount,'2026-11-20 12:00Z')
     RETURNING id INTO broker_fee;
     INSERT INTO soporte VALUES(x.rubro,x.extra,'broker:'||broker_fee);
   ELSE
     UPDATE comisiones_devengadas SET comision_mxn=x.amount,liquidacion_id=x.settlement,
       estado=CASE WHEN x.extra THEN 'Devengada' ELSE 'Liquidada' END::estado_comision WHERE id=dev;
     INSERT INTO soporte VALUES(x.rubro,x.extra,dev::text);
   END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',operador,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM registrar_pago_liquidacion(v,'2026-11-30','Transferencia','SPEI-WF');
 PERFORM registrar_pago_liquidacion(ef,'2026-11-30','Efectivo','EF-WF');
 PERFORM crm_pagar_liquidacion_broker(pago,'2026-11-30','SPEI-BR-WF');
 RESET ROLE;
 INSERT INTO casos SELECT f.rubro,f.fuente,lp_source('${org}','commission_payment',f.fuente,'2026-11-01'),
 EXISTS(SELECT FROM lp_outbox WHERE org='${org}' AND kind='commission_payment' AND source=f.fuente AND status='queued')
 FROM (VALUES ('vendedor-transferencia',v::text),('vendedor-efectivo',ef::text),('broker','broker:'||pago::text)) f(rubro,fuente);
 IF NOT EXISTS (SELECT FROM casos WHERE rubro='broker' AND datos ? 'issue') THEN RAISE EXCEPTION 'sin cargo'; END IF;
 DELETE FROM lp_outbox WHERE org='${org}' AND source IN (v::text,'broker:'||pago);
 INSERT INTO bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,abono,saldo,hash_dedupe,origen)
 SELECT '${org}','${bank}','2026-11-30','SPEI',ref,m,0,0,h,'estado_cuenta'
 FROM (VALUES ('SPEI-WF',300,'wf1'),('SPEI-BR-WF',500,'wf2'),('SPEI-WF',300,'wf3')) t(ref,m,h);
 IF coalesce(lp_source('${org}','commission_payment',v::text,'2026-11-01')->>'issue','') NOT LIKE 'Hay más%'
   THEN RAISE EXCEPTION 'cargo ambiguo'; END IF;
 DELETE FROM bbva_movimientos WHERE organization_id='${org}' AND hash_dedupe='wf3';
END $$;
CREATE TEMP TABLE previo AS
 SELECT r.*,lp_source('${org}','payment',r.fresh->>'support','2026-11-01') AS cartola
 FROM (SELECT c.*,lp_source('${org}','commission_payment',c.fuente,'2026-11-01') AS fresh,
   EXISTS(SELECT FROM lp_outbox WHERE org='${org}' AND kind='commission_payment' AND source=c.fuente AND status='queued') AS requeued
   FROM casos c WHERE rubro<>'vendedor-efectivo') r
 UNION ALL SELECT c.*,NULL,true,NULL FROM casos c WHERE rubro='vendedor-efectivo';
`;

export function scenarios(extra = "") {
  const rows = JSON.parse(
    db(
      "lc",
      setup +
        extra +
        `
    SELECT json_agg(z) FROM (
      SELECT p.*, (SELECT json_agg(json_build_object('source',s.origen,
        'data',lp_source('${org}','commission',s.origen,'2026-11-01')) ORDER BY s.extra)
        FROM soporte s WHERE s.rubro=p.rubro) fees
      FROM previo p
    ) z;`,
    ),
  );
  assert.equal(rows.length, 3);
  assert.equal(
    new Set(rows.flatMap((r) => r.fees.map((f) => f.data.paymentId))).size,
    5,
  );
  return rows;
}

const receive = (p, status = "pending") => `${ingest(p)}
  IF ack->>'status' IS DISTINCT FROM '${status}' THEN RAISE EXCEPTION 'acuse %',ack; END IF;`;

export async function verifyCommission({
  rubro,
  fuente,
  datos,
  en_cola,
  fresh,
  cartola,
  requeued,
  fees,
  baja,
  cambio,
}) {
  assert.equal(en_cola, true);
  assert.equal(requeued, true);
  assert.equal(datos.state, "active");
  const cash = rubro === "vendedor-efectivo";
  const details = cash ? datos : fresh;
  const { ctx, seed } = mappings([
    ["role:commission_payable", "205-90-312", "PASIVO"],
    ["role:unapplied_payment", "110-90-312", "ACTIVO"],
    ["cash:MXN", "101-90-312", "ACTIVO"],
    ["category:commission:" + details.category, "601-90-312", "GASTOS"],
  ]);
  const key = "segment:" + fees[0].data.allocations[0].shipmentId;
  ctx.segments.push({ id: "qa_com_seg", companyId: co, isActive: true });
  ctx.mappings = ctx.mappings.filter((m) => m.key !== key);
  ctx.mappings.push({ company_id: co, key, segment_id: "qa_com_seg" });
  const setupLP =
    seed +
    `
    INSERT INTO business_segments(id,company_id,code,name,is_active) VALUES('qa_com_seg','${co}','CWF','Comisiones',true);
    INSERT INTO lc_mappings(company_id,key,segment_id) VALUES('${co}','${key}','qa_com_seg')
      ON CONFLICT (company_id,key) DO UPDATE SET segment_id=excluded.segment_id;`;
  const approve = (
    p,
  ) => `${review(p, plan(p, ctx, p.data.cancelledOn || p.data.date))}
    IF ack->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'aprobación %',ack; END IF;`;
  const expectFailure = (p, reason) => `
    BEGIN ${approve(p)} RAISE EXCEPTION 'Faltó el control ${reason}';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'${reason}' THEN RAISE; END IF; END;`;
  assert.equal(fees.length, cash ? 1 : 2);
  assert.deepEqual(details.commissions, [
    { source: fees[0].source, amount: details.amount },
  ]);
  const initial = event("commission_payment", fuente, datos);
  const payment = cash
    ? initial
    : event("commission_payment", fuente, fresh, 2);
  let query =
    receive(initial, cash ? "pending" : "blocked") +
    (cash ? "" : receive(payment));
  query += expectFailure(payment, "LC_COMMISSION_SOURCE");
  for (const f of fees) {
    assert.equal(f.data.state, "active");
    assert.equal(f.data.amount, details.amount);
    assert.equal(f.data.thirdParty, details.thirdParty);
    const fee = event("commission", f.source, f.data);
    query += receive(fee) + approve(fee);
  }

  let ids = `'${payment.id}'`;
  const source = () => (rubro === "broker" ? "broker:" : "") + newId();
  if (cash) {
    assert.equal(datos.bankId, undefined);
    query += approve(payment) + approve(payment);
  } else {
    assert.match(datos.issue, /Importa el cargo/);
    assert.equal(fresh.bankId, cartola.bankId);
    assert.ok(fresh.method);
    assert.equal(fresh.reference, cartola.reference);
    assert.equal(fresh.support, "bank:" + cartola.support);
    const lookup = {
      from: () => lookup,
      select: () => lookup,
      eq: () => lookup,
      is: () => lookup,
      maybeSingle: async () => ({ data: { id: cartola.support } }),
    };
    const data = await getSource(
      { ...lookup, rpc: async () => ({ data: cartola }) },
      org,
      "payment",
      fresh.support,
      "2026-11-01",
    );
    const charge = event("payment", fresh.support, data);
    ids += `,'${charge.id}'`;
    query +=
      receive(charge) +
      expectFailure(payment, "LC_COMMISSION_BANK_PENDING") +
      approve(charge);
    query +=
      receive(event("payment", fresh.support, data, 2), "linked") +
      approve(payment) +
      approve(payment);
    // Otra comisión válida del mismo beneficiario no puede reutilizar el SPEI.
    const duplicate = event("commission_payment", source(), {
      ...fresh,
      commissions: [{ source: fees[1].source, amount: fresh.amount }],
    });
    query +=
      receive(duplicate) + expectFailure(duplicate, "LC_COMMISSION_BANK_USED");
    if (baja) {
      assert.equal(baja.state, "cancelled");
      const rev = {
        ...event("payment", fresh.support, baja, 3),
        previous_poliza_id: "original",
      };
      ids += `,'${rev.id}'`;
      query +=
        receive(event("commission_payment", fuente, cambio, 3), "blocked") +
        receive(rev) +
        expectFailure(rev, "LC_COMMISSION_STILL_APPLIED");
    }
  }
  // El mismo devengo no se puede pagar de nuevo cambiando a efectivo.
  const reused = event("commission_payment", source(), {
    ...details,
    method: "01",
    bankId: undefined,
    support: undefined,
  });
  query += receive(reused) + expectFailure(reused, "LC_COMMISSION_SOURCE");
  query += out(
    "result",
    `(SELECT jsonb_build_object('n',count(distinct m.poliza_id),
    'cash',sum(abono-cargo) FILTER(WHERE m.account_id='${cash ? "cross_101-90-312" : "pc_collection_bank"}'),
    'debt',sum(cargo-abono) FILTER(WHERE m.account_id='cross_205-90-312'),
    'transit',sum(cargo-abono) FILTER(WHERE m.account_id='cross_110-90-312'))
   FROM poliza_movements m JOIN lc_proposals p ON p.poliza_id=m.poliza_id WHERE p.id IN (${ids}))`,
  );
  const { result } = lp(query, setupLP);
  assert.deepEqual(result, {
    n: cash ? 1 : 2,
    cash: details.amount,
    debt: details.amount,
    transit: cash ? null : 0,
  });
  return result;
}
