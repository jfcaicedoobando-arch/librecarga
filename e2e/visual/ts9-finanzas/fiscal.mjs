import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "../../../scripts/puente/local-docker.mjs";
import { call } from "../../../scripts/puente/local-fixtures.mjs";
import { laboratorio } from "./laboratorio.mjs";
import { conEdge } from "./edge.mjs";

await laboratorio(ctx => conEdge(ctx, async post => {
  const { org, admin, ref, page, go, token } = ctx;
  const cliente = randomUUID(), embarque = randomUUID(), serie = randomUUID();
  sql("lc", `BEGIN; SET LOCAL ROLE postgres;
    INSERT INTO clientes(id,organization_id,nombre,email,rfc,regimen_fiscal,codigo_postal,uso_cfdi_default,forma_pago_default,metodo_pago_default,dias_credito)
      VALUES('${cliente}','${org}','Cliente TS9','cliente@example.test','EKU9003173C9','601','64000','G03','99','PPD',2);
    INSERT INTO contactos_cliente(organization_id,cliente_id,nombre,email) VALUES('${org}','${cliente}','Cobranza','cobranza@example.test');
    INSERT INTO factura_series(id,organization_id,codigo,prefijo) VALUES('${serie}','${org}','TS9','TS');
    INSERT INTO facturapi_credenciales(organization_id,ambiente,api_key_sandbox_secret_name,facturapi_org_id,datos_fiscales_completos,certificado_cargado)
      VALUES('${org}','sandbox','FACTURAPI_KEY_TS9_SANDBOX','TS9',true,true);
    COMMIT;`);
  function altaProforma(embarque,expediente,numero) {
    const proforma = randomUUID();
    sql("lc", `BEGIN; SET LOCAL ROLE postgres;
    INSERT INTO embarques(id,organization_id,cliente_id,expediente,estado,modo,tipo,vendedora_id)
      VALUES('${embarque}','${org}','${cliente}','${expediente}','Confirmado','Marítimo','Importación','${admin}');
    INSERT INTO proformas(id,organization_id,numero,cliente_id,cliente_nombre,expediente,embarque_id,estado_cliente,subtotal_mxn,iva_mxn,total_mxn)
      VALUES('${proforma}','${org}','${numero}','${cliente}','Cliente TS9','${expediente}','${embarque}','aceptada',1000,160,1160);
    INSERT INTO conceptos_venta(organization_id,embarque_id,proforma_id,descripcion,cantidad,precio_unitario,total,moneda,aplica_iva,tasa_iva_aplicada,tipo_iva)
      VALUES('${org}','${embarque}','${proforma}','Flete',1,1000,1000,'MXN',true,0.16,'gravado_16');
    COMMIT;`);
    return proforma;
  }
  const numero = "PR-"+ref;
  const proforma = altaProforma(embarque,"ELFIN00888",numero);
  const rpc = async (name,body) => {
    const res = await call("lc","/rest/v1/rpc/"+name,{method:"POST",token,body});
    assert.ok(res.status>=200 && res.status<300,res.data?.message);
    return res.data;
  };
  await go("/facturacion");
  await page.getByRole("button",{name:/^preparar$/i}).click();
  await page.getByRole("tab",{name:/proformas listas/i}).click();
  await page.getByRole("row").filter({hasText:numero}).waitFor();
  // La selección y conversión viven en el listado de proformas.
  await go("/proformas?estado=aceptada");
  const fila = page.getByRole("row").filter({hasText:numero});
  await fila.getByRole("checkbox").check();
  const conversion = page.waitForResponse(r=>r.url().endsWith("/rpc/convertir_proformas_a_factura"));
  await page.getByRole("button",{name:/convertir a factura/i}).click();
  const convertido = await conversion;
  assert.deepEqual(convertido.request().postDataJSON().p_proforma_ids,[proforma]);
  assert.equal(convertido.status(),200);
  const facturas = await convertido.json();
  assert.equal(facturas.length,1);
  const original = facturas[0].id;
  assert.match(original,/^[\da-f-]{36}$/);
  assert.equal(sql("lc",`SELECT count(*) FROM facturas WHERE id='${original}' AND estado='Borrador' AND proforma_id='${proforma}' AND metodo_pago='PPD' AND total=1160`),"1");
  const espera = nombre => page.waitForResponse(r => r.url().endsWith("/functions/v1/"+nombre));
  const dialog = page.getByRole("dialog");
  async function timbrar(id) {
    await go("/facturacion/"+id);
    await page.getByRole("button",{name:"Timbrar factura",exact:true}).click();
    const response = espera("facturapi-emitir");
    await dialog.getByRole("button",{name:"Timbrar ahora",exact:true}).click();
    const result = await response;
    assert.equal(result.request().postDataJSON().factura_id, id);
    assert.equal(result.status(),200);
    assert.equal(sql("lc",`SELECT count(*) FROM facturas WHERE id='${id}' AND estado='Emitida' AND uuid_fiscal IS NOT NULL AND total=1160 AND ambiente='sandbox'`),"1");
    assert.equal(sql("lc",`SELECT count(*) FROM bitacora_actividad WHERE organization_id='${org}' AND usuario_id='${admin}' AND entidad_id='${id}' AND accion='facturapi_emitida'`),"1");
  }
  await timbrar(original);
  console.log("Emisión OK");
  await go("/facturacion/"+original);
  await page.getByRole("button",{name:/registrar pago/i}).click();
  await dialog.getByLabel(/monto/i).fill("580");
  await dialog.getByLabel(/forma de pago/i).click();
  await page.getByRole("option", { name:/efectivo/i }).click();
  const rep = espera("facturapi-emitir-rep");
  await dialog.getByRole("button",{name:/guardar|registrar/i}).click();
  assert.equal((await rep).status(),200);
  assert.equal(sql("lc",`SELECT count(*) FROM pagos_factura WHERE factura_id='${original}' AND deleted_at IS NULL AND monto_aplicado_factura=580 AND estado_rep='Timbrado' AND uuid_rep IS NOT NULL`),"1");
  console.log("Cobro y REP OK");
  await go("/cobranza/aging");
  await page.getByText(/580\.00/).first().waitFor();
  await page.getByText(/cliente ts9/i).first().waitFor();
  console.log("Aging OK");
  await go("/cobranza");
  await page.getByRole("button",{name:/Enviar recordatorio de pago para/i}).click();
  await dialog.getByText(/cobranza@example.test/).first().waitFor();
  const envio = espera("cxc-recordatorio-confirmar");
  await dialog.getByRole("button",{name:"Enviar recordatorio",exact:true}).click();
  assert.equal((await envio).status(),200);
  assert.equal(sql("lc",`SELECT count(*) FROM factura_recordatorios WHERE factura_id='${original}' AND enviado_por='${admin}'`),"1");
  console.log("Recordatorio y bitácora OK");
  await go("/comisiones");
  await page.getByText(/580\.00/).first().waitFor();
  assert.equal(sql("lc",`SELECT count(*) FROM comisiones_devengadas WHERE factura_id='${original}' AND vendedora_id='${admin}' AND monto_cobrado_mxn=580 AND utilidad_prorrateada_mxn=500 AND estado='Devengada'`),"1");
  console.log("Comisión OK");
  const hoy = sql("lc","SELECT fecha_negocio_mx()");
  const nc = randomUUID();
  const concepto = sql("lc",`SELECT id FROM conceptos_factura WHERE factura_id='${original}' AND deleted_at IS NULL`);
  const nota = await call("lc","/rest/v1/factura_notas_credito",{ method:"POST",token,body:{
    id:nc,organization_id:org,factura_id:original,folio:"BORRADOR-"+ref,motivo:"Descuento",descripcion:"Descuento parcial",
    monto:116,moneda:"MXN",tipo_cambio:1,estado:"Borrador",fecha_emision:hoy,serie:"NC",uso_cfdi:"G02",forma_pago:"15",created_by:admin,
    conceptos:[{concepto_factura_id:concepto,descripcion:"Flete",cantidad:1,precio_unitario:100,clave_sat:"78101800",clave_unidad:"E48",tipo_iva:"gravado_16",tasa_iva:0.16}],
  } });
  assert.equal(nota.status,201,nota.data?.message);
  const timbreNC = await post("facturapi-emitir-nota-credito",{nota_credito_id:nc});
  assert.equal(timbreNC.status,200);
  const aplica = () => call("lc","/rest/v1/factura_notas_credito?id=eq."+nc+"&estado=eq.Timbrada&select=id",{
    token,method:"PATCH",headers:{Prefer:"return=representation"},body:{estado:"Aplicada"},
  });
  const aplicada = await aplica();
  assert.equal(aplicada.status,200,aplicada.data?.message);
  assert.deepEqual(aplicada.data,[{id:nc}]);
  assert.deepEqual((await aplica()).data,[]);
  const cartera = await rpc("cxc_aging_clientes",{p_fecha:hoy,p_org:org});
  assert.equal(cartera.length,1);
  assert.equal(cartera[0].saldo_total,464);
  const intento = await call("lc","/rest/v1/rpc/duplicar_factura_para_sustitucion",{
    token,method:"POST",body:{p_factura_id:original},
  });
  assert.equal(intento.data.code,"23514");
  assert.match(intento.data.message,/LC_FAC_SUSTITUCION_CON_PAGOS/);
  console.log("Crédito parcial, cartera y bloqueo de sustitución con cobros OK");
  async function sustituir(original,origen) {
    const abrir = async () => {
      await go("/facturacion/" + original);
      await page.getByRole("button",{name:"Más acciones",exact:true}).click();
      await page.getByRole("menuitem",{name:"Sustituir CFDI",exact:true}).click();
      await dialog.waitFor();
    };
    const duplicar = async () => {
      const response = page.waitForResponse(r => r.url().endsWith("/rpc/duplicar_factura_para_sustitucion"));
      await dialog.getByRole("button",{name:"Crear borrador y continuar",exact:true}).click();
      const result = await response;
      assert.equal(result.status(),200);
      const id = await result.json();
      assert.match(id,/^[\da-f-]{36}$/);
      await page.waitForURL("**/facturacion/"+id);
      return id;
    };
    await abrir();
    const descartada = await duplicar();
    const intentoPago = await call("lc","/rest/v1/rpc/registrar_pago_factura_atomico",{
      token,method:"POST",body:{
        p_factura_id:original,p_fecha_pago:hoy,p_monto:10,p_moneda:"MXN",p_tipo_cambio:1,p_monto_aplicado_factura:10,
        p_forma_pago:"01",p_client_request_id:randomUUID(),
      },
    });
    assert.equal(intentoPago.data.code,"23514");
    assert.match(intentoPago.data.message,/LC_PAGO_FACTURA_EN_SUSTITUCION/);
    await go("/cobranza");
    const numero = sql("lc",`SELECT numero FROM facturas WHERE id='${original}'`);
    const seleccion = page.getByRole("checkbox",{name:"Seleccionar factura "+numero,exact:true});
    await seleccion.waitFor();
    assert.equal(await seleccion.isEnabled(),false);
    if (origen) assert.equal(sql("lc",`SELECT factura_id FROM proformas WHERE id='${origen}' AND estado_proforma='facturada'`),original);
    await abrir();
    const cancelar = dialog.getByRole("button",{name:"Cancelar original",exact:true});
    await cancelar.waitFor();
    assert.equal(await dialog.getByRole("button",{name:"Crear borrador y continuar",exact:true}).count(),0);
    assert.equal(await cancelar.isEnabled(),false);
    const progreso = () => page.evaluate(key => sessionStorage.getItem(key), "sustitucion:"+original);
    assert.equal(JSON.parse(await progreso()).nuevaId,descartada);
    await rpc("eliminar_factura_borrador",{p_factura_id:descartada});
    await abrir();
    await dialog.getByRole("button",{name:"Crear borrador y continuar",exact:true}).waitFor();
    assert.equal(await progreso(),null);
    if (origen) assert.equal(sql("lc",`SELECT factura_id FROM proformas WHERE id='${origen}' AND estado_proforma='facturada'`),original);
    const sustituta = await duplicar();
    assert.notEqual(descartada,sustituta);
    await timbrar(sustituta);
    // Sin caché de sesión, el detalle reanuda el enlace real, sin ofrecer crear otro.
    await page.evaluate(key => sessionStorage.removeItem(key), "sustitucion:"+original);
    await abrir();
    const cancelacion = espera("facturapi-cancelar");
    await cancelar.click();
    const acuse = await cancelacion;
    assert.equal(acuse.status(),200);
    const solicitud = acuse.request().postDataJSON();
    assert.equal(solicitud.motivo,"01");
    assert.equal(solicitud.factura_id,original);
    assert.equal(solicitud.sustituida_por_factura_id,sustituta);
    assert.equal(sql("lc",`SELECT estado FROM facturas WHERE id='${original}' AND sustituida_por='${sustituta}'`),"Sustituida");
    assert.equal(sql("lc",`SELECT estado FROM facturas WHERE id='${sustituta}' AND sustituye_a='${original}'`),"Emitida");
    assert.equal(sql("lc",`SELECT count(*) FROM bitacora_actividad WHERE organization_id='${org}' AND usuario_id='${admin}' AND entidad_id='${original}' AND accion='facturapi_sustituida'`),"1");
    if (origen) assert.equal(sql("lc",`SELECT factura_id FROM proformas WHERE id='${origen}' AND estado_proforma='facturada'`),sustituta);
    console.log("Sustitución y cancelación", origen ? "de proforma" : "manual","OK");
    return sustituta;
  }
  const manual = await rpc("crear_factura_manual_idempotente",{
    p_request_id:randomUUID(),p_factura:{
      organization_id:org,cliente_id:cliente,cliente_nombre:"Cliente TS9",rfc_cliente:"EKU9003173C9",
      numero:"MAN-"+ref,serie:"TS",fecha_emision:hoy,fecha_vencimiento:hoy,subtotal:1000,iva:160,total:1160,
      uso_cfdi:"G03",forma_pago:"99",metodo_pago:"PPD",dias_credito:30,moneda:"MXN",tipo_cambio:1,
    },p_conceptos:[{descripcion:"Manejo",cantidad:1,precio_unitario:1000,total:1000,clave_sat:"78101800",tipo_iva:"gravado_16",tasa_iva_aplicada:0.16}],
  });
  await timbrar(manual);
  const vigente = await sustituir(manual);
  const cobro = {
    p_factura_id:vigente,p_fecha_pago:hoy,p_monto:580,p_moneda:"MXN",p_tipo_cambio:1,p_monto_aplicado_factura:580,
    p_forma_pago:"01",p_referencia:"Cobro "+ref,p_client_request_id:randomUUID(),
  };
  const registrado = await rpc("registrar_pago_factura_atomico",cobro);
  const pago = registrado.pago_id;
  assert.match(pago,/^[\da-f-]{36}$/);
  assert.equal((await rpc("registrar_pago_factura_atomico",cobro)).pago_id,pago);
  assert.equal(sql("lc",`SELECT estado_rep FROM pagos_factura WHERE id='${pago}'`),"Pendiente");
  const timbrarRep = () => post("facturapi-emitir-rep",{pago_id:pago});
  assert.equal((await timbrarRep()).status,200);
  const duplicado = await timbrarRep();
  assert.equal(duplicado.status,409);
  assert.equal(duplicado.data.error,"ya_timbrado_rep");
  assert.equal(sql("lc",`SELECT count(*) FROM pagos_factura WHERE factura_id='${vigente}' AND deleted_at IS NULL`),"1");
  assert.equal(sql("lc",`SELECT estado_rep FROM pagos_factura WHERE id='${pago}' AND monto_aplicado_factura=580 AND uuid_rep IS NOT NULL`),"Timbrado");
  console.log("Pago repetido y REP tardío OK");
  const origen = altaProforma(randomUUID(),"ELFIN00889","SUB-"+ref);
  const [previa] = await rpc("convertir_proformas_a_factura",{
    p_proforma_ids:[origen],p_serie_id:serie,p_metodo_pago:"PPD",p_forma_pago:"99",p_uso_cfdi:"G03",
    p_dias_credito:2,p_request_id:randomUUID(),
  });
  await timbrar(previa.id);
  await sustituir(previa.id,origen);
}));
