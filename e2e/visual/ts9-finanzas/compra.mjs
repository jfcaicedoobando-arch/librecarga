import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { jwt } from "../../../scripts/puente/local-config.mjs";
import { sql } from "../../../scripts/puente/local-docker.mjs";
import { address, call } from "../../../scripts/puente/local-fixtures.mjs";

async function subirPdf(token,bucket,archivo,pdf) {
  const url = address("lc") + "/storage/v1/object/" + bucket + "/" + archivo;
  const headers = { apikey:jwt("anon"), Authorization:"Bearer "+token, "Content-Type":"application/pdf" };
  const put = await fetch(url,{method:"POST",redirect:"error",headers,body:pdf});
  assert.ok(put.ok,bucket+" "+put.status);
  const get = await fetch(url,{headers,redirect:"error"});
  assert.ok(get.ok);
  assert.deepEqual(Buffer.from(await get.arrayBuffer()),pdf);
}

export async function compra({org,ref,page,go,token,admin}) {
  const categoria = randomUUID(), cuenta = randomUUID(), factura = randomUUID();
  const cliente = randomUUID(), embarque = randomUUID(), entrante = randomUUID(), costo = randomUUID();
  const hoy = sql("lc","SELECT fecha_negocio_mx()");
  const post = async (path,body,method="POST") => {
    const res = await call("lc","/rest/v1/"+path,{token,method,body});
    assert.ok(res.status>=200 && res.status<300,path+" "+res.status+" "+(res.data?.message ?? ""));
    return res.data;
  };
  sql("lc", `BEGIN; SET LOCAL ROLE postgres;
    INSERT INTO presupuesto_categorias(id,organization_id,nombre) VALUES('${categoria}','${org}','Flete ${ref}');
    INSERT INTO cuentas_bancarias(id,organization_id,alias,moneda,saldo_inicial,fecha_saldo_inicial)
      VALUES('${cuenta}','${org}','Cuenta ${ref}','USD',1000,'${hoy}');
    INSERT INTO clientes(id,organization_id,nombre,email,rfc)
      VALUES('${cliente}','${org}','Cliente TS9','cliente@example.test','EKU9003173C9');
    INSERT INTO embarques(id,organization_id,cliente_id,expediente,estado,modo,tipo,tipo_cambio_usd)
      VALUES('${embarque}','${org}','${cliente}','ELFIN00899','Confirmado','Marítimo','Importación',20);
    COMMIT;`);
  const nombre = "Pacific " + ref;
  const agente = await post("rpc/crear_agente_provisional",{p_nombre:nombre,p_pais:"US",p_contacto:"Marta",p_email:"agente@example.test"});
  assert.match(agente,/^[\da-f-]{36}$/);
  const proveedor = sql("lc",`SELECT proveedor_id FROM costeo_agentes WHERE id='${agente}'`);
  assert.match(proveedor,/^[\da-f-]{36}$/);
  const datos = {
    id:factura,organization_id:org,proveedor_id:proveedor,proveedor_nombre:nombre,categoria_presupuesto_id:categoria,
    embarque_id:embarque,folio_proveedor:"FT-"+ref,fecha_emision:hoy,moneda:"USD",tipo_cambio_usd:20,
    subtotal:250,iva:0,total:250,estado:"Vigente",
  };
  const denegada = await call("lc","/rest/v1/proveedor_facturas",{token,method:"POST",body:datos});
  assert.equal(denegada.data.code,"23514");
  assert.match(denegada.data.message,/pendiente de aprobación/i);
  await post("proveedores?id=eq."+proveedor,{ rfc:"TS9-US-"+ref,swift_bic:"TESTUS00" },"PATCH");
  await post("rpc/aprobar_proveedor_provisional",{p_proveedor_id:proveedor});
  console.log("Proveedor provisional, bloqueo y aprobación OK");
  await post("conceptos_costo",{id:costo,organization_id:org,embarque_id:embarque,proveedor_id:proveedor,
    proveedor_nombre:nombre,concepto:"Flete",monto:250,moneda:"USD"});
  const print = await page.context().newPage();
  await print.setContent("<h1>"+nombre+"</h1><h2>FT-"+ref+"</h2><p>Ocean freight ELFIN00899 · USD 250.00 MXN/USD 20.00</p>");
  const pdf = await print.pdf();
  await print.close();
  const hash = createHash("sha256").update(pdf).digest("hex");
  const archivo = "FT-"+ref+".pdf";
  const inbox = org+"/"+embarque+"/"+hash.slice(0,16)+"-"+archivo;
  await subirPdf(token,"cxp-inbox",inbox,pdf);
  await post("embarque_facturas_entrantes",{
    id:entrante,organization_id:org,embarque_id:embarque,proveedor_id:proveedor,subido_por:admin,
    archivo_path:inbox,archivo_hash:hash,nombre_archivo:archivo,monto_declarado:250,moneda_declarada:"USD",
  });
  await post("embarque_facturas_entrantes_conceptos",{entrante_id:entrante,concepto_costo_id:costo,organization_id:org,monto_sugerido:250});
  await go("/compras/buzon");
  await page.getByText(/ELFIN00899/).first().waitFor();
  await page.getByText(/250\.00/).first().waitFor();
  const archivoPdf = org+"/cfdi/"+factura+"/"+archivo;
  await post("proveedor_facturas",datos);
  await post("proveedor_facturas_conceptos",{
    organization_id:org,proveedor_factura_id:factura,concepto_costo_id:costo,descripcion:"Flete",cantidad:1,monto:250,iva:0,
  });
  await subirPdf(token,"facturas",archivoPdf,pdf);
  await post("proveedor_facturas?id=eq."+factura,{archivo_pdf_url:archivoPdf},"PATCH");
  const capturar = () => post("rpc/capturar_factura_entrante",{p_documento_id:entrante,p_factura_id:factura});
  await capturar();
  await capturar();
  await post("rpc/aprobar_factura_proveedor",{
    p_id:factura,p_aprobar:true,p_motivo:"Compra extranjera sintética",
    p_expected_updated_at:sql("lc",`SELECT updated_at FROM proveedor_facturas WHERE id='${factura}'`),
  });
  assert.equal(sql("lc",`SELECT estado FROM embarque_facturas_entrantes WHERE id='${entrante}' AND proveedor_factura_id='${factura}' AND xml_path IS NULL`),"capturada");
  assert.equal(sql("lc",`SELECT estado_aprobacion FROM proveedor_facturas WHERE id='${factura}' AND archivo_pdf_url='${archivoPdf}' AND archivo_xml_url IS NULL`),"aprobada");
  console.log("Factura extranjera desde buzón y PDF íntegro OK");
  return {factura,proveedor,cuenta,hoy,embarque,post};
}
