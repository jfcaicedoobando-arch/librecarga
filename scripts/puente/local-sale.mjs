import { assertPosting } from "./local-posting.mjs";
// Caso integral repetible. No lee configuración remota ni utiliza credenciales de usuario.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { jwt } from "./local-config.mjs";
import { docker, net, paq, sql } from "./local-docker.mjs";
import { address, call, fixture, login } from "./local-fixtures.mjs";
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const { org, company, rfc } = fixture;
const customer = "83380000-0000-4000-8000-000000000721";
const shipment = "83380000-0000-4000-8000-000000000722";
const invoice = "83380000-0000-4000-8000-000000000723";
const fiscal = "FC112233-0000-4000-8000-000000000724";
const day = "2026-11-10";
const xml = [
  '<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0"',
  ' Fecha="' + day +
  'T12:00:00" Folio="PC724" SubTotal="100" Total="116" Moneda="MXN" MetodoPago="PPD" FormaPago="99" TipoDeComprobante="I">',
  '<cfdi:Emisor Rfc="' + rfc +
  '" Nombre="Empresa sintetica"/><cfdi:Receptor Rfc="BBB010101BBB" Nombre="Cliente sintetico"/>',
  '<cfdi:Conceptos><cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ValorUnitario="100" Descripcion="Flete" Importe="100"/></cfdi:Conceptos>',
  '<cfdi:Impuestos TotalImpuestosTrasladados="16"><cfdi:Traslados><cfdi:Traslado Base="100" Impuesto="002" TasaOCuota="0.160000" Importe="16" TipoFactor="Tasa"/></cfdi:Traslados></cfdi:Impuestos>',
  '<cfdi:Complemento><tfd:TimbreFiscalDigital UUID="' + fiscal + '"/></cfdi:Complemento></cfdi:Comprobante>',
].join("");
const [admin, accountant] = await Promise.all([login("lc", "lc-admin"), login("lp", "lp-contador")]);
async function run(action, options = {}) {
  const r = await call("lc", "/functions/v1/librepaq-sync", {
    method: "POST",
    token: admin.access_token,
    body: { action, org, ...options },
  });
  assert.equal(r.status, 200, action + " " + (r.data?.error ?? r.status));
  return r.data;
}
assert.equal((await run("status")).link.state, "active");
const token = jwt("service_role");
const bucket = "facturas";
const info = await call("lc", "/storage/v1/bucket/" + bucket, { token });
if (info.status === 404 || info.status === 400) {
  const created = await call("lc", "/storage/v1/bucket", {
    method: "POST",
    token,
    body: { id: bucket, name: bucket, public: false },
  });
  assert.equal(created.status, 200);
} else {
  assert.equal(info.status, 200);
  assert.equal(info.data.public, false);
}
const key = org + "/emitidas/" + fiscal + ".xml";
const put = await fetch(address("lc") + "/storage/v1/object/" + bucket + "/" + key, {
  method: "POST",
  body: xml,
  headers: {
    Authorization: "Bearer " + token,
    apikey: jwt("anon"),
    "content-type": "application/xml",
    "x-upsert": "true",
  },
});
assert.equal(put.status, 200);
if (sql("lc", "select count(*) from public.facturas where id='" + invoice + "'") === "0") {
  sql(
    "lc",
    `BEGIN; SET LOCAL ROLE postgres;
    INSERT INTO public.clientes(id,organization_id,nombre,email)
      VALUES('${customer}','${org}','Cliente sintético PC724','pc724@example.test');
    INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado)
      VALUES('${shipment}','${org}','${customer}','ELIMP00724','Marítimo','Importación','Confirmado');
    INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,embarque_id,
        fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,metodo_pago)
      VALUES('${invoice}','${org}','${customer}','Cliente sintético PC724','BBB010101BBB','PC724',
        '${shipment}','${day}','2026-12-10','MXN',100,16,116,'Borrador','PPD');
    INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
      VALUES('${invoice}','${org}','${shipment}','Flete',1,100,100,'MXN');
    UPDATE public.facturas SET estado='Emitida',uuid_fiscal='${fiscal}',factura_xml_backup_path='${key}' WHERE id='${invoice}';
    COMMIT;`,
  );
}
await run("sync");
const event = sql(
  "lc",
  "SELECT id FROM public.lp_outbox WHERE org='" + org + "' AND kind='sale' AND source='" + invoice +
    "' ORDER BY version DESC LIMIT 1",
);
assert.match(event, /^[a-f0-9-]{36}$/);
const inspect = () =>
  JSON.parse(
    sql(
      "lp",
      "SELECT json_build_object('status',status,'reason',reason,'xml',data->>'xml','poliza',poliza_id) " +
        "FROM public.lc_proposals WHERE company_id='" + company + "' AND id='" + event + "'",
    ),
  );
const received = inspect();
assert.ok(["pending", "approved"].includes(received.status), received.status + " " + received.reason);
assert.equal(received.xml, xml);
const period = "2026-11-30";
const totals = async () => run("reconciliation", { period });
if (received.status === "pending") {
  assertPosting(event, null);
  const prior = await totals();
  assert.equal(prior.expected.revenue - prior.actual.revenue, 100);
  assert.equal(prior.expected.cxc - prior.actual.cxc, 116);
  const result = spawnSync("bun", ["tests/librecarga-e2e.ts"], {
    cwd: paq,
    encoding: "utf8",
    windowsHide: true,
    timeout: 90000,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      USERPROFILE: process.env.USERPROFILE,
      LP_BRIDGE_MODE: "approve",
      LP_BRIDGE_EVENT: event,
      LP_BRIDGE_E2E_TOKEN: accountant.access_token,
      LP_BRIDGE_E2E_KEY: jwt("anon"),
    },
  });
  if (result.status !== 0) {
    throw Error(
      "Aprobación: " +
        String(result.error ?? result.stderr).replaceAll(accountant.access_token, "[JWT]").slice(-1500),
    );
  }
}
await run("sync");
const after = inspect();
assert.equal(after.status, "approved");
assert.ok(after.poliza);
const acuse = sql("lc", "SELECT poliza_id FROM public.lp_outbox WHERE id='" + event + "' AND status='approved'");
assert.equal(acuse, after.poliza);
assertPosting(event, 116);
const report = await totals();
assert.equal(report.actual.revenue, 100);
assert.equal(report.actual.cxc, 116);
assert.deepEqual(report.actual, report.expected);
const ledger = await run("reconciliation", { period, metric: "revenue", page: 0 });
assert.ok(
  ledger.some((line) =>
    line.poliza_id === acuse && line.event_id === event && line.shipment === "ELIMP00724" && line.amount === 100
  ),
);
assert.equal(
  sql(
    "lp",
    "SELECT count(*) FROM public.cfdi_documents WHERE company_id='" + company + "' AND upper(uuid)='" + fiscal +
      "' AND poliza_id='" + acuse + "'",
  ),
  "1",
);
console.log("Embarque → factura PPD y XML privado → póliza → acuse y conciliación por expediente", report.actual);
