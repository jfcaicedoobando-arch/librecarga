import assert from "node:assert/strict";
import { jwt } from "../local-config.mjs";
import { address, fixture, login } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";
import { checkNetwork } from "../browser/apps.mjs";
const { org, rfc, company } = fixture;

// SÓLO se prepara la fotografía inicial sintética en las bases efímeras del puente.
// Las operaciones posteriores de conciliación y sustitución no usan escrituras SQL.
export async function iniciar() {
  checkNetwork();
  for (const k of ["lc","lp"]) {
    assert.equal(sql(k,"SHOW cron.launch_active_jobs"),"off");
    assert.equal(sql(k,"SELECT count(*)>200 FROM puente_test.migrations"),"t");
    const ok = await fetch(address(k)+"/health",{ redirect:"error" });
    assert.equal(await ok.text(),"puente-local-"+k);
  }
  const [a,b] = await Promise.all([login("lc","lc-admin"), login("lp","lp-owner")]);
  const actor = a.user.id, owner = b.user.id;
  assert.equal(sql("lc",`SELECT count(*) FROM public.organizations WHERE id='${org}' AND nombre='Puente Aislado A'`),"1");
  assert.equal(sql("lp",`SELECT count(*) FROM public.companies WHERE id='${company}' AND user_id='${owner}'`),"1");
  sql("lc",`BEGIN;
    UPDATE public.organizations SET onboarding_completado=true WHERE id='${org}' AND NOT onboarding_completado;
    INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
      VALUES('${org}','${rfc}',fecha_negocio_mx()-90,'paused',true,'${company}','puente-simulado',false,false)
      ON CONFLICT (org) DO NOTHING;
    INSERT INTO public.facturapi_credenciales(organization_id,ambiente,facturapi_org_id,api_key_sandbox_secret_name)
      VALUES('${org}','sandbox','org-qa','FACTURAPI_KEY_REP_TEST') ON CONFLICT DO NOTHING;
    INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd,origen,fuente)
      VALUES(fecha_negocio_mx()-1,17,fecha_negocio_mx()-2,'cron','banxico_sie') ON CONFLICT DO NOTHING;
    COMMIT;`);
  sql("lp",`BEGIN;
    SELECT set_config('request.jwt.claims','{"sub":"${owner}","role":"authenticated"}',true);
    SELECT public.lc_set_enabled('${company}',true);
    INSERT INTO public.lc_links(company_id,org_id,rfc,cutoff,token_hash,source_paused)
      VALUES('${company}','${org}','${rfc}',current_date-90,repeat('c',64),true) ON CONFLICT DO NOTHING;
    INSERT INTO public.erp27_pilot VALUES('${company}') ON CONFLICT DO NOTHING;
    INSERT INTO public.fiscal_firms(workspace_id,owner_user_id,verification_ref)
      SELECT organization_id,user_id::uuid,'prueba-rep' FROM public.companies WHERE id='${company}'
      ON CONFLICT DO NOTHING;
    COMMIT;`);
  return {actor, fecha:sql("lc","SELECT fecha_negocio_mx()-1"), lc:a, lp:b};
}
async function guardar(path, body) {
  const response = await fetch(address("lc")+"/storage/v1/object/facturas/"+path, {
    method:"POST", body, redirect:"error", headers:{ apikey:jwt("anon"), Authorization:"Bearer "+jwt("service_role"),
      "content-type":"application/xml", Connection:"close" },
  });
  assert.equal(response.status,200,(await response.text()).slice(0,140));
}
export async function sembrar(c, actor) {
  const ruta = org + "/emitidas/" + c.cfdi + ".xml";
  const respaldo = org + "/rep/" + c.original + ".xml";
  const pagado = c.modo !== "pendiente";
  const fechaBanco = c.modo === "fecha" ? "date '"+c.fecha+"'-31" : "date '"+c.fecha+"'";
  const conceptos = c.tasas.map(([tasa,base]) => `('${c.factura}','${org}','Servicio sintético',1,${base},${base},'USD',
      '${tasa?"gravado_16":"tasa_0"}',${tasa})`).join(",");
  sql("lc",`BEGIN;
    SET LOCAL ROLE postgres;
    SELECT set_config('request.jwt.claims','{"sub":"${actor}","role":"authenticated"}',true);
    INSERT INTO public.clientes(id,organization_id,nombre,email)
      VALUES('${c.cliente}','${org}','PRUEBA','cl-${c.cliente}@example.test') ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
      VALUES('${c.banco}','${org}','Cobro ${c.banco.slice(0,8)}','BBVA','USD',0,fecha_negocio_mx()-60,true) ON CONFLICT(id) DO NOTHING;
    INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,subtotal,iva,total,moneda,
      metodo_pago,tipo_cambio,fecha_emision,fecha_vencimiento,estado,ambiente,factura_xml_backup_path)
      VALUES('${c.factura}','${org}','${c.cliente}','PRUEBA','BBB010101BBB','LAB-${c.factura.slice(0,8)}',
        ${c.subtotal},${c.iva},${c.monto},'USD','PPD',18,'${c.fecha}',fecha_negocio_mx()+30,'Borrador','sandbox','${ruta}');
    INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,
      moneda,tipo_iva,tasa_iva_aplicada) VALUES ${conceptos};
    UPDATE public.facturas SET estado='Emitida',uuid_fiscal='${c.cfdi}',facturapi_id='lab-${c.factura}',timbrado_en=now()-interval '1 day'
      WHERE id='${c.factura}';
    -- El guard de nuevas altas no admite paridad 1 en USD. Importamos un único registro
    -- histórico timbrado al inicio, con restauración transaccional antes de abrir la UI.
    ALTER TABLE public.pagos_factura DISABLE TRIGGER trg_pagos_factura_monto_convertido;
    ALTER TABLE public.pagos_factura DISABLE TRIGGER trg_set_estado_rep_pago;
    INSERT INTO public.pagos_factura(id,organization_id,factura_id,fecha_pago,forma_pago,monto,monto_aplicado_factura,
      moneda,tipo_cambio,estado_rep,uuid_rep,ambiente,facturapi_rep_id,rep_xml_backup_path,folio_rep,serie_rep,
      cuenta_bancaria_id,created_by,timbrado_rep_en)
      VALUES('${c.pago}','${org}','${c.factura}','${c.fecha}','03',${c.monto},${c.monto},'USD',1,'Timbrado',
        '${c.original}','sandbox','${c.proveedor}','${respaldo}',${c.folio},'P','${c.banco}','${actor}',now());
    ALTER TABLE public.pagos_factura ENABLE TRIGGER trg_pagos_factura_monto_convertido;
    ALTER TABLE public.pagos_factura ENABLE TRIGGER trg_set_estado_rep_pago;
    DO $$ BEGIN
      IF EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.pagos_factura'::regclass AND tgenabled='D')
      THEN RAISE EXCEPTION 'Falta una protección antes de iniciar la prueba'; END IF;
    END $$;
    INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,abono,
      hash_dedupe,estado_conciliacion,conciliado_por,conciliado_at,pago_factura_id,origen)
      VALUES('${c.movimiento}','${org}','${c.banco}','${c.fecha}','Cobro QA','QA',0,${c.monto},'${c.pago}',
        'Conciliado','${actor}',now(),'${c.pago}','sistema');
    ${c.partida>1?"":`INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
      VALUES('${c.banco}','${c.linea}','laboratorio'::bytea,'qa.csv','${actor}');
    INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
      archivo,huella,ocurrencia,autor,origen) VALUES('${c.linea}','${org}','${c.banco}','USD',${fechaBanco},
      'QA','Cobro de prueba',${c.deposito??c.monto},${c.deposito??c.monto},'qa.csv','${c.linea}',1,'${actor}','${c.linea}');`}
    ${pagado && !c.sinVinculo?`INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
      VALUES('${c.linea}','${c.movimiento}',${c.monto},'Evidencia histórica del laboratorio','${actor}',gen_random_uuid());`:""}
    COMMIT;`);
  sql("lp",`BEGIN;
    INSERT INTO public.polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,origin,review_status,cfdi_uuid)
      SELECT 'p-${c.pago}','${company}','INGRESO',coalesce(max(folio),0)+1,'${c.fecha}',${c.fecha.slice(0,4)},
        ${Number(c.fecha.slice(5,7))},'Rep fiscal sintético','ADD_AUTO','BORRADOR','${c.original}' FROM public.polizas WHERE company_id='${company}';
    INSERT INTO public.cfdi_documents(id,company_id,uuid,fecha,fecha_pago,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
      receptor_rfc,receptor_nombre,concepto_principal,xml_raw,poliza_id,moneda,total)
      VALUES('d-${c.pago}','${company}','${c.original}','${c.fecha}','${c.fecha}','P','EMITIDO','${rfc}','PRUEBA',
        'BBB010101BBB','PRUEBA','Cobro',${quote(c.xmlOriginal)},'p-${c.pago}','USD',${c.monto});
    COMMIT;`);
  await guardar(respaldo,c.xmlOriginal);
  if (c.modo !== "faltante") await guardar(ruta,c.xmlFactura);
}
function quote(text) { return "'"+text.replaceAll("'","''")+"'"; }
