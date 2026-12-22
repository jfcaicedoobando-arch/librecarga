import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "../../../scripts/puente/local-docker.mjs";
import { call, login } from "../../../scripts/puente/local-fixtures.mjs";
import { laboratorio } from "./laboratorio.mjs";

import { compra } from "./compra.mjs";

await laboratorio(async ctx => {
  const {ref,page,go,token,origin} = ctx;
  const {factura,proveedor,cuenta,hoy,embarque,post} = await compra(ctx);
  const alta = await call("lc", "/rest/v1/rpc/registrar_anticipo_proveedor", { method:"POST", token, body:{
    p_proveedor_id: proveedor, p_monto: 100, p_moneda: "USD", p_tipo_cambio_usd:20, p_fecha_anticipo:hoy,
    p_metodo_pago:"Transferencia", p_cuenta_bancaria_id:cuenta, p_referencia:"TS9-" + ref, p_request_id:randomUUID(),
  } });
  assert.equal(alta.status, 200, alta.data?.message);
  const anticipo = alta.data.id;
  assert.match(anticipo, /^[\da-f-]{36}$/);
  const rpc = "/rest/v1/rpc/aplicar_anticipo_a_factura";
  const intentos = [];
  // Dos solicitudes simultáneas, ACK perdido y reintento explícito desde la misma pantalla.
  await page.route(origin + rpc, async route => {
    const body = route.request().postDataJSON();
    intentos.push(body);
    if (intentos.length !== 1) return route.continue();
    const enviar = () => call("lc",rpc,{method:"POST",token,body});
    const [a,b] = await Promise.all([enviar(), enviar()]);
    assert.equal(a.status, 200, a.data?.message);
    assert.equal(b.status, 200, b.data?.message);
    assert.match(a.data.id, /^[\da-f-]{36}$/);
    assert.equal(a.data.id,b.data.id);
    return route.abort("failed");
  });
  await go("/compras/facturas/" + factura);
  await page.getByRole("tab", { name:/pagos/i }).click();
  await page.getByRole("button", { name:/aplicar anticipo/i }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#apl-monto-f").fill("37.51");
  const aplicar = dialog.getByRole("button", { name: "Aplicar anticipo" });
  const fallo = page.waitForEvent("requestfailed", r => r.url() === origin + rpc);
  await aplicar.click();
  await fallo;
  await aplicar.click();
  await dialog.waitFor({state:"hidden"});
  assert.equal(intentos.length,2);
  assert.deepEqual(intentos[0],intentos[1]);
  assert.match(intentos[0].p_request_id,/^[\da-f-]{36}$/);
  assert.equal(intentos[0].p_monto,37.51);
  assert.equal(sql("lc", `SELECT COUNT(*) FROM anticipos_aplicaciones WHERE anticipo_id='${anticipo}' AND deleted_at IS NULL`),"1");
  assert.equal(Number(sql("lc", `SELECT saldo_disponible FROM anticipos_proveedor WHERE id='${anticipo}'`)),62.49);
  assert.equal(Number(sql("lc", `SELECT saldo FROM v_proveedor_facturas_saldo WHERE proveedor_factura_id='${factura}'`)),212.49);
  assert.equal(sql("lc", `SELECT COUNT(*) FROM bbva_movimientos WHERE cuenta_bancaria_id='${cuenta}' AND deleted_at IS NULL AND cargo=100`),"1");
  await page.getByText(/212\.49/).first().waitFor();
  for (const [ruta, importe] of [
    ["/compras/por-pagar", /212\.49/],
    ["/compras/anticipos", /62\.49/],
    ["/compras/pagos", /37\.51/],
    ["/tesoreria/estado-cuenta?cuenta=" + cuenta, /900\.00/],
  ]) {
    await go(ruta);
    await page.getByText(importe).first().waitFor();
    console.log(ruta.split("?")[0], "OK");
  }
  const otro = (await login("lc","lc-admin-b")).access_token;
  const oculto = await call("lc","/rest/v1/anticipos_proveedor?select=id&id=eq."+anticipo,{ token:otro });
  assert.equal(oculto.status,200);
  assert.deepEqual(oculto.data,[]);
  const ajeno = await call("lc",rpc,{method:"POST",token:otro,body:intentos[0]});
  assert.ok(ajeno.status>=400 && ajeno.status<500, "No debe acceder por la clave de otro cliente");
  console.log("Anticipo USD, concurrencia, reintento, un cargo y aislamiento correctos.");
  const pago = {
    p_factura_id:factura,p_fecha_pago:hoy,p_monto:212.49,p_moneda:"USD",p_metodo_pago:"Transferencia",
    p_referencia:"Pago "+ref,p_cuenta_bancaria_id:cuenta,p_tipo_cambio_usd:20,p_client_request_id:randomUUID(),
  };
  const pagar = () => post("rpc/registrar_pago_proveedor_atomico",pago);
  const [primero,segundo] = await Promise.all([pagar(),pagar()]);
  assert.match(primero.pago_id,/^[\da-f-]{36}$/);
  assert.match(primero.movimiento_id,/^[\da-f-]{36}$/);
  assert.equal(primero.pago_id,segundo.pago_id);
  assert.equal(primero.movimiento_id,segundo.movimiento_id);
  assert.notEqual(primero.reintento,segundo.reintento);
  assert.equal(Number(sql("lc", `SELECT saldo FROM v_proveedor_facturas_saldo WHERE proveedor_factura_id='${factura}'`)),0);
  assert.equal(Number(sql("lc", `SELECT sum(monto_en_moneda_factura) FROM pagos_proveedor WHERE proveedor_factura_id='${factura}' AND deleted_at IS NULL`)),250);
  assert.equal(sql("lc",`SELECT count(*) FROM bbva_movimientos WHERE cuenta_bancaria_id='${cuenta}' AND deleted_at IS NULL`),"2");
  assert.equal(Number(sql("lc",`SELECT sum(cargo) FROM bbva_movimientos WHERE cuenta_bancaria_id='${cuenta}' AND deleted_at IS NULL`)),312.49);
  const pnl = await post("rpc/pnl_financiero_embarque",{_embarque_id:embarque});
  assert.equal(pnl.estado_costos,"completo");
  assert.equal(pnl.costo.real_mxn,5000);
  await go("/tesoreria/estado-cuenta?cuenta="+cuenta);
  await page.getByText(/687\.51/).first().waitFor();
  console.log("Pago simultáneo, CxP, costos y banco conciliados.");
});
