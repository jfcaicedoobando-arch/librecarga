// Parcialidad de PC724. Cada ejecución avanza sólo la fase indicada.
import assert from "node:assert/strict";
import { jwt } from "./local-config.mjs";
import { docker, net, sql } from "./local-docker.mjs";
import { address, call, fixture, login } from "./local-fixtures.mjs";

const phase = process.argv[2];
assert.ok(["receipt", "rep", "cancel"].includes(phase), "Uso: local-collection.mjs receipt|rep|cancel");
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const { org, rfc } = fixture;
const invoice = "83380000-0000-4000-8000-000000000723";
const invoiceUuid = "FC112233-0000-4000-8000-000000000724";
const bank = "83380000-0000-4000-8000-000000000731";
const requestId = "83380000-0000-4000-8000-000000000732";
const repUuid = "FC112233-0000-4000-8000-000000000733";
function plusDays(iso, offset) {
  const date = new Date(iso + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
const reference = "PC724-BBVA-01", hash = "pc724-cartola-58";
const token = (await login("lc", "lc-admin")).access_token;
const read = query => sql("lc", query);
const paymentFilter = `organization_id='${org}' AND factura_id='${invoice}' AND client_request_id='${requestId}'`;
const uuidPattern = /^[a-f0-9-]{36}$/i;

async function invoke(route, body) {
  const result = await call("lc", route, { method: "POST", token, body });
  assert.equal(result.status, 200, String(result.data?.message ?? result.data?.error ?? route));
  return result.data;
}
async function rpc(name, body) { return await invoke("/rest/v1/rpc/" + name, body); }
assert.equal(read(`SELECT count(*) FROM public.facturas WHERE organization_id='${org}' AND id='${invoice}'
  AND metodo_pago='PPD' AND upper(uuid_fiscal)='${invoiceUuid}' AND total=116 AND deleted_at IS NULL`), "1");

const issued = read(`SELECT fecha_emision FROM public.facturas WHERE id='${invoice}' AND organization_id='${org}'`);
const depositDay = plusDays(issued, 1), repDay = plusDays(issued, 3), cancelDay = plusDays(issued, 6);
const businessDay = read("SELECT public.fecha_negocio_mx()");
assert.ok(depositDay <= businessDay, "La factura del laboratorio debe permitir el cobro en la fecha de negocio vigente");
const reportDay = { receipt: depositDay, rep: repDay, cancel: cancelDay }[phase];
if (phase === "receipt") {
  read(`INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES('${bank}','${org}','BBVA puente PC724','BBVA','MXN',0,'${issued}') ON CONFLICT(id) DO UPDATE SET fecha_saldo_inicial=excluded.fecha_saldo_inicial
    WHERE cuentas_bancarias.organization_id=excluded.organization_id AND cuentas_bancarias.alias=excluded.alias
      AND cuentas_bancarias.fecha_saldo_inicial>excluded.fecha_saldo_inicial AND NOT EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.cuenta_bancaria_id=excluded.id);`);
  const receipt = await rpc("registrar_pago_factura_atomico", {
    p_factura_id: invoice, p_fecha_pago: depositDay, p_monto: 58, p_moneda: "MXN", p_tipo_cambio: 1,
    p_monto_aplicado_factura: 58, p_forma_pago: "03", p_referencia: reference, p_notas: "",
    p_cuenta_bancaria_id: bank, p_client_request_id: requestId, p_diferencia_cambiaria_mxn: 0,
  });
  assert.match(receipt.pago_id, uuidPattern);
  const raw = read(`SELECT row_to_json(x) FROM (SELECT id,cuenta_bancaria_id,fecha,cargo,abono,hash_dedupe,pago_factura_id,referencia
    FROM public.bbva_movimientos WHERE organization_id='${org}' AND cuenta_bancaria_id='${bank}'
    AND pago_factura_id='${receipt.pago_id}' AND deleted_at IS NULL) x`);
  assert.ok(raw, "El cobro debe generar su espejo antes de conciliar");
  const { id, ...fingerprint } = JSON.parse(raw);
  if (fingerprint.hash_dedupe !== hash) {
    const absorption = await rpc("absorber_espejos_importacion", { p_cuenta_bancaria_id: bank, p_filas: [{
      fecha: depositDay, cargo: 0, abono: 58, saldo: 58, concepto: "Parcialidad PC724", referencia: reference,
      hash_dedupe: hash, espejo_revisado_id: id, espejo_revisado_huella: fingerprint,
    }] });
    assert.equal(absorption.absorbidos, 1);
  }
}

const payment = read(`SELECT id FROM public.pagos_factura WHERE ${paymentFilter}`);
assert.match(payment, uuidPattern, "Se requiere el cobro capturado en la fase receipt");
const state = () => read(`SELECT estado_rep FROM public.pagos_factura WHERE ${paymentFilter}`);
const key = org + "/rep/" + repUuid + ".xml";

function repXml() {
  return [
    '<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:pago20="http://www.sat.gob.mx/Pagos20" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Serie="PC" Folio="733"',
    ' Fecha="' + repDay + 'T12:00:00" Moneda="XXX" SubTotal="0" Total="0" TipoDeComprobante="P">',
    '<cfdi:Emisor Rfc="' + rfc + '" Nombre="Empresa sintetica" RegimenFiscal="601"/><cfdi:Receptor Rfc="BBB010101BBB" Nombre="Cliente sintetico" UsoCFDI="CP01"/>',
    '<cfdi:Conceptos><cfdi:Concepto ClaveProdServ="84111506" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago" ValorUnitario="0" Importe="0" ObjetoImp="01"/></cfdi:Conceptos>',
    '<cfdi:Complemento><pago20:Pagos Version="2.0"><pago20:Totales MontoTotalPagos="58.00" TotalTrasladosBaseIVA16="50.00" TotalTrasladosImpuestoIVA16="8.00"/>',
    '<pago20:Pago FechaPago="' + depositDay + 'T12:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="58.00" NumOperacion="' + reference + '">',
    '<pago20:DoctoRelacionado IdDocumento="' + invoiceUuid + '" MonedaDR="MXN" EquivalenciaDR="1" NumParcialidad="1" ImpSaldoAnt="116.00" ImpPagado="58.00" ImpSaldoInsoluto="58.00" ObjetoImpDR="02">',
    '<pago20:ImpuestosDR><pago20:TrasladosDR><pago20:TrasladoDR BaseDR="50.00" ImpuestoDR="002" TipoFactorDR="Tasa" TasaOCuotaDR="0.160000" ImporteDR="8.00"/></pago20:TrasladosDR></pago20:ImpuestosDR></pago20:DoctoRelacionado>',
    '<pago20:ImpuestosP><pago20:TrasladosP><pago20:TrasladoP BaseP="50.00" ImpuestoP="002" TipoFactorP="Tasa" TasaOCuotaP="0.160000" ImporteP="8.00"/></pago20:TrasladosP></pago20:ImpuestosP></pago20:Pago></pago20:Pagos>',
    '<tfd:TimbreFiscalDigital Version="1.1" UUID="' + repUuid + '" FechaTimbrado="' + repDay + 'T12:00:00"/></cfdi:Complemento></cfdi:Comprobante>',
  ].join("");
}
if (phase === "rep" && state() !== "Timbrado") {
  assert.equal(state(), "Pendiente");
  const service = jwt("service_role");
  const reply = await fetch(address("lc") + "/storage/v1/object/facturas/" + key, {
    method: "POST", body: repXml(), headers: { Authorization: "Bearer " + service, apikey: jwt("anon"),
      "content-type": "application/xml", "x-upsert": "true" }, signal: AbortSignal.timeout(30000),
  });
  assert.ok(reply.ok, "El respaldo fiscal debe existir en el Storage privado");
  // Este UPDATE representa la respuesta aceptada del PAC simulado, después de guardar el archivo original.
  read(`BEGIN; SET LOCAL ROLE postgres; UPDATE public.pagos_factura SET estado_rep='Timbrado',uuid_rep='${repUuid}',
    folio_rep='733',serie_rep='PC',facturapi_rep_id='PC-733',timbrado_rep_en='${repDay}T12:00:00-06:00',
    ambiente='live',rep_xml_backup_path='${key}' WHERE ${paymentFilter} AND estado_rep='Pendiente'; COMMIT;`);
}
if (phase === "cancel" && state() !== "Cancelado") {
  assert.equal(state(), "Timbrado");
  // El SAT simulado confirma la cancelación. Los triggers de cartera y conciliación siguen activos.
  read(`BEGIN; SET LOCAL ROLE postgres; UPDATE public.pagos_factura SET estado_rep='Cancelado',rep_cancellation_status='accepted',
    rep_cancelado_en='${cancelDay}T12:00:00-06:00',rep_motivo_cancel='02'
    WHERE ${paymentFilter} AND uuid_rep='${repUuid}' AND estado_rep='Timbrado'; COMMIT;`);
}
assert.equal(state(), { receipt: "Pendiente", rep: "Timbrado", cancel: "Cancelado" }[phase]);
const linked = phase === "cancel" ? "pago_factura_id IS NULL AND estado_conciliacion='Pendiente'"
  : `pago_factura_id='${payment}' AND estado_conciliacion='Conciliado'`;
const statement = read(`SELECT id FROM public.bbva_movimientos WHERE organization_id='${org}' AND cuenta_bancaria_id='${bank}'
  AND hash_dedupe='${hash}' AND abono=58 AND origen='estado_cuenta' AND deleted_at IS NULL AND ${linked}`);
assert.match(statement, uuidPattern);

const events = () => JSON.parse(read(`SELECT jsonb_object_agg(k,id) FROM (
  SELECT DISTINCT ON(kind,source) CASE WHEN source='bank:${statement}' THEN 'extracto' ELSE kind END k,id,status
  FROM public.lp_outbox WHERE org='${org}' AND ((kind IN ('receipt','rep') AND source='${payment}')
    OR (kind='receipt' AND source='bank:${statement}')) ORDER BY kind,source,version DESC) e
  WHERE status IN('pending','approved','linked','blocked','superseded')`) || "{}");
let ids = {};
for (let attempt=0; attempt<12; attempt++) {
  await invoke("/functions/v1/librepaq-sync", { action:"sync", org });
  ids = events() ?? {};
  if (ids.rep && ids.receipt && ids.extracto) break;
}
for (const key of ["receipt","rep","extracto"]) assert.match(ids[key] ?? "", uuidPattern);
const totals = await invoke("/functions/v1/librepaq-sync", { action:"reconciliation", org, period:reportDay });
assert.equal(totals.expected.cxc, phase === "cancel" ? 116 : 58);
assert.equal(totals.expected.banks, 58);
console.log(JSON.stringify({ eventos: ids, saldos: { cxc: totals.expected.cxc, bancos: totals.expected.banks } }));
