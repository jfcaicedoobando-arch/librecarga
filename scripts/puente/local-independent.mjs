// La misma empresa usa la Bóveda y el diario antes del puente y con otra empresa vinculada.
import assert from "node:assert/strict";
import { assertLocalDocker, docker, net, sql } from "./local-docker.mjs";
import { call, login, user } from "./local-fixtures.mjs";

assertLocalDocker();
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const base = process.argv.includes("--base");
const company = "pc_sin_integraciones", role = "lp-independiente";
const hasBridge = sql("lp", "SELECT to_regclass('public.lc_links') IS NOT NULL") === "t";
assert.equal(hasBridge, !base);
if (base) {
  const owner = await user("lp", role);
  assert.match(owner, /^[a-f0-9-]{36}$/);
  sql("lp", `BEGIN;
    INSERT INTO public.organizations(id,name,owner_user_id) VALUES ('pc_ws_libre','Despacho sin integraciones','${owner}');
    INSERT INTO public.companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
      VALUES ('${company}','${owner}','pc_ws_libre','Independiente','IND010101AA1','601','64000');
    INSERT INTO public.accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance)
      VALUES ('pc_libre_gasto','${company}','601-01','Gastos','GASTOS','DEUDORA',2,true,'601.01',0),
             ('pc_libre_caja','${company}','101-01','Caja','ACTIVO','DEUDORA',2,true,'101.01',0);
    COMMIT;`);
}
const { access_token: token } = await login("lp", role);
const api = (route, body, method = body ? "POST" : "GET") =>
  call("lp", "/rest/v1/" + route, { method, token, body });
const ok = async (route, body, method) => {
  const res = await api(route, body, method);
  assert.ok(res.status < 300, route + " " + res.status + " " + (res.data?.message || ""));
  return res.data;
};
const [row] = await ok("companies?select=*&id=eq." + company);
assert.equal(row.id, company);
assert.equal(row.librecarga_enabled, base ? undefined : false);
const docs = () => ok("cfdi_documents?company_id=eq." + company + "&select=uuid,moneda,total,is_foreign_no_cfdi&order=uuid");
const expected = [
  { uuid: "93000000-0000-4000-8000-000000000001", moneda: "MXN", total: 116, is_foreign_no_cfdi: false },
  { uuid: "EXT-LC-725", moneda: "USD", total: 25, is_foreign_no_cfdi: true },
  { uuid: "NOCFDI-CAJA", moneda: "MXN", total: 45, is_foreign_no_cfdi: true },
];
if (base) {
  await ok("cfdi_documents", expected.map((d, i) => ({
    ...d, id: "pc_manual_" + i, company_id: company, fecha: "2026-11-04T12:00:00-06:00",
    tipo_comprobante: "I", direction: "RECIBIDO", folio: ["F1", "LC-725", "CAJA"][i],
    emisor_rfc: i === 1 ? "XEXX010101000" : "SYN010101AA1", emisor_nombre: "Proveedor de prueba",
    receptor_rfc: row.rfc, receptor_nombre: row.name, concepto_principal: "Compra manual",
    tipo_cambio: i === 1 ? 18.5 : 1, subtotal: d.total, xml_raw: i === 0 ? "<fixture/>" : "",
  })));
} else {
  assert.equal(sql("lp", "SELECT count(*) FROM lc_links WHERE active"), "1");
  assert.equal(sql("lp", "SELECT count(*) FROM lc_links WHERE company_id='" + company + "'"), "0");
  assert.match((await api("rpc/lc_issue_code", { p_company: company })).data.message, /LC_DISABLED/);
  assert.match((await api("companies?id=eq." + company, { librecarga_enabled: true }, "PATCH")).data.message, /LC_USE_SETTINGS/);
  await ok("companies?id=eq." + company, { current_period: 11 }, "PATCH");
  assert.deepEqual(await ok("lc_proposals?select=id"), []);
  assert.deepEqual(await ok("lc_mappings?select=key"), []);
  assert.deepEqual(await ok("lc_changes?select=company_id"), []);
  const attempt = await api("lc_mappings", { company_id: company, key: "role:cost", account_id: "pc_libre_gasto" });
  assert.ok(attempt.status >= 400);
  assert.equal(sql("lp", "SELECT count(*) FROM lc_mappings WHERE company_id='" + company + "'"), "0");
}
assert.deepEqual(await docs(), expected);
const journal = () => ok("polizas?company_id=eq." + company + "&select=id,origin,review_status,concepto&order=id");
const policy = n => ({ id: "pc_manual_pol_" + n, origin: "MANUAL", review_status: "APROBADA", concepto: "Caja chica " + n });
if (!base) assert.deepEqual((await journal()).filter(p => p.id === policy(1).id), [policy(1)]);
const n = base ? 1 : 2;
const manual = policy(n);
await ok("rpc/upsert_poliza_atomic", {
  p_company_id: company, p_poliza: { id: manual.id, tipo: "DIARIO", ejercicio: 2026, periodo: 11,
    fecha: "2026-11-04T12:00:00-06:00", concepto: manual.concepto, reviewStatus: "APROBADA" },
  p_movements: [
    { id: manual.id + "_1", accountId: "pc_libre_gasto", cargo: 45, abono: 0 },
    { id: manual.id + "_2", accountId: "pc_libre_caja", cargo: 0, abono: 45 },
  ], p_cfdi_uuids: [],
});
assert.deepEqual(await journal(), base ? [policy(1)] : [policy(1), policy(2)]);
const movements = await ok("poliza_movements?poliza_id=like.pc_manual_pol_*&select=poliza_id,cargo,abono,line_position&order=poliza_id,line_position");
assert.equal(movements.length, n * 2);
for (const entry of await journal()) {
  assert.deepEqual(movements.filter(r => r.poliza_id === entry.id), [
    { poliza_id: entry.id, cargo: 45, abono: 0, line_position: 1 },
    { poliza_id: entry.id, cargo: 0, abono: 45, line_position: 2 },
  ]);
}
for (const field of ["cargo", "abono"]) assert.equal(movements.reduce((s, r) => s + r[field], 0), 45 * n);
if (!base) {
  assert.equal(sql("lp", "SELECT count(*) FROM lc_changes WHERE company_id='" + company + "'"), "0");
  assert.equal(sql("lp", "SELECT count(*) FROM lc_proposals WHERE company_id='" + company + "'"), "0");
  assert.equal(sql("lp", "SELECT count(*) FROM lc_pdf_files WHERE company_id='" + company + "'"), "0");
}
console.log("Empresa independiente, tres documentos intactos y diario manual cuadrado.", { base, polizas: n });
