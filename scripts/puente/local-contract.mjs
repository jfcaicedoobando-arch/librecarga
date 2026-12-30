// Sólo después de local-integration.mjs. La salida nunca contiene las claves del laboratorio.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { call, fixture, login } from "./local-fixtures.mjs";
import { cronSecret } from "./local-services.mjs";
import { docker, net, paq, root, sql } from "./local-docker.mjs";
import { accrualChecks, accrualSource, evidenceChecks, evidenceSource } from "./local-capabilities.mjs";

const { org, company } = fixture;
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const contract = (dir, fn) =>
  readFileSync(join(dir, "supabase/functions", fn, "contract.ts"), "utf8").replaceAll("\r\n", "\n");
const source = contract(root, "librepaq-sync");
const receiver = contract(paq, "librecarga");
const documents = (dir, fn) => join(dir, "supabase/functions", fn, "documentContract.ts");
const optional = documents(paq, "librecarga");
if (existsSync(join(paq, "supabase/migrations/20261230000006_lp_invoice_cobertura.sql"))) {
  const fields = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  assert.equal(fields(documents(root, "librepaq-sync")), fields(optional));
} else assert.equal(existsSync(optional), false);
if (evidenceSource !== evidenceChecks) {
  // Sólo se admite este par de contratos para el despliegue escalonado.
  const digest = text => createHash("sha256").update(text).digest("hex");
  const [current, previous] = evidenceSource ? [source, receiver] : [receiver, source];
  assert.equal(digest(previous), "21f972434e76005e3a003670a483d1710271e83e729568e7c804a9b021c33d06");
  assert.equal(digest(current), "5305d191d8f0ee68383da5f3217de2c14dcb62befeca03772a56ecf8d997ad9b");
} else if (accrualSource === accrualChecks) {
  assert.equal(source, receiver);
} else {
  // Solo se admite esta extensión aditiva entre las dos versiones consecutivas.
  const extension = `  // Provisiones expresadas en la moneda del concepto y ligadas a su soporte.
  originalAmount?: number;
  coveredAmount?: number;
  coveredOn?: string;
  // La comisión nace del cobro. La liquidación identifica los devengos íntegros.
  paymentId?: string;
  commissions?: Array<{ source: string; amount: number }>;
`;
  const [current, previous] = accrualSource ? [source, receiver] : [receiver, source];
  assert.ok(current.includes(extension));
  assert.equal(current.replace(extension, ""), previous);
}
const pdfReader = (dir, fn) => readFileSync(join(dir, "supabase/functions", fn, "pdf.ts"), "utf8").replaceAll("\r\n", "\n");
const sendingPdf = pdfReader(root, "librepaq-sync");
const receivingPdf = pdfReader(paq, "librecarga");
if (accrualSource === accrualChecks) {
  assert.equal(sendingPdf, receivingPdf);
} else {
  // Para el despliegue escalonado se fijan ambos lectores completos. Las pruebas
  // HTTP verifican además el hash del archivo original después de su entrega.
  const digest = text => createHash("sha256").update(text).digest("hex");
  const [current, previous] = accrualSource ? [sendingPdf, receivingPdf] : [receivingPdf, sendingPdf];
  assert.equal(digest(previous), "bde88b86bb6e53692830201f71eec3a4bbbf2684aa576c3005635794166d003a");
  assert.equal(digest(current), "fbc88d28fae1074e4961147464d2c248d845a9261cdca05e76b768e62285e4bc");
}
assert.equal(sql("lc", "SELECT schedule FROM cron.job WHERE jobname='librepaq-sync'"), "20 seconds");
assert.equal(sql("lc", "SELECT command LIKE '%timeout_milliseconds := 120000)%' FROM cron.job WHERE jobname='librepaq-sync'"), "t");
assert.equal(sql("lc", "SHOW cron.launch_active_jobs"), "off");
const trigger = (secret) =>
  call("lc", "/functions/v1/librepaq-sync", {
    method: "POST",
    body: { action: "cron" },
    headers: { "X-Cron-Secret": secret },
  });
assert.equal((await trigger("")).status, 401);
const token = sql("lc", "SELECT credential FROM public.lp_connections WHERE state='active' AND org='" + org + "'");
if (!token) throw Error("Falta la vinculación de la empresa sintética A.");
const api = (path, body) =>
  call("lp", "/functions/v1/librecarga/v1/" + path, { method: body ? "POST" : "GET", body, token });
const capabilities = await api("document-capabilities");
if (existsSync(optional)) {
  const pilot = sql("lp", "SELECT EXISTS(SELECT FROM erp27_pilot WHERE company_id='" + company + "')");
  assert.equal(capabilities.status, pilot === "t" ? 200 : 403);
  if (pilot === "t") {
    assert.equal(capabilities.data.company, company);
    assert.equal(capabilities.data.org, org);
    assert.equal(capabilities.data.bankStatements, 1);
    if (existsSync(join(paq, "supabase/migrations/20261230000085_lp_recepcion_documental.sql"))) {
      assert.equal(capabilities.data.bankDocuments, 1);
    }
    assert.equal(capabilities.data.costCoverage, 1);
  }
} else assert.equal(capabilities.status, 404);
const accountant = await login("lp", "lp-contador");
const other = await login("lp", "lp-owner-b");
const count = () => Number(sql("lp", "SELECT count(*) FROM public.polizas WHERE company_id='" + company + "'"));
const before = count();
const make = (kind, data = {}) => ({
  id: randomUUID(),
  source: randomUUID(),
  org,
  kind,
  version: 1,
  data: { date: "2027-03-15", currency: "MXN", amount: 80, rate: 1, reference: "LAB", state: "active", ...data },
});
const sample = make("advance", { bankId: "test-bank" });
assert.equal((await api("events", { ...sample, org: fixture.otherOrg })).status, 422);
assert.equal((await api("events", { ...sample, kind: "unknown" })).status, 422);
assert.equal((await api("events", { ...sample, data: { ...sample.data, date: "2027-02-29" } })).status, 422);
for (const field of ["paymentOn", "reclassifiedOn", "cancelledOn"]) {
  assert.equal((await api("events", { ...sample, data: { ...sample.data, [field]: "2027-02-29" } })).status, 422);
}
if (evidenceChecks) {
  for (const field of ["invoiceReview", "bankEvidence"]) {
    assert.equal((await api("events", make("advance", { [field]: {} }))).status, 422);
  }
}
const concurrent = await Promise.all([api("events", sample), api("events", sample)]);
for (const result of concurrent) {
  assert.equal(result.status, 200);
  assert.equal(result.data.status, "pending");
}
assert.deepEqual(concurrent[0].data, concurrent[1].data);
const ack = await api("events/" + sample.id);
assert.deepEqual(ack.data, concurrent[0].data);
assert.equal((await api("events", { ...sample, data: { ...sample.data, amount: 81 } })).status, 409);
assert.equal((await api("events/" + randomUUID())).status, 404);
const review = (key) =>
  call("lp", "/rest/v1/rpc/lc_review", {
    token: key,
    method: "POST",
    body: {
      p_company: company,
      p_event: sample.id,
      p_action: "reject",
      p_reason: "Falta el estado de cuenta",
      p_poliza: null,
      p_movements: null,
      p_cfdi: null,
    },
  });
assert.ok((await review(other.access_token)).status >= 400);
assert.equal((await review(accountant.access_token)).data.status, "rejected");
assert.equal((await api("events", sample)).data.status, "rejected");
const next = { ...sample, id: randomUUID(), version: 3 };
assert.equal((await api("events", next)).data.status, "pending");
assert.equal((await api("events", { ...sample, id: randomUUID(), version: 2 })).data.status, "superseded");
assert.equal((await api("events/" + next.id)).data.status, "pending");
const seq = await api("changes?since=0");
assert.ok(seq.data.some((row) => row.event_id === sample.id && row.status === "rejected"));
assert.ok(seq.data.every((row, index) => !index || row.seq > seq.data[index - 1].seq));

const kinds = [
  "sale",
  "purchase",
  "sale_credit",
  "purchase_credit",
  "receipt",
  "payment",
  "rep",
  "advance",
  "advance_refund",
  "advance_apply",
  "adjustment",
  "transfer",
  "commission",
  "commission_payment",
  "insurance",
  "accrual_cost",
  "accrual_income",
];
const rows = kinds.map((kind) => make(kind, { issue: "Diagnóstico de laboratorio", state: "pending" }));
// La evidencia acompaña al evento incluso con el receptor anterior. No autoriza el asiento.
if (evidenceSource) {
  Object.assign(rows.find(r => r.kind === "purchase").data, {
    foreign: true,
    invoiceReview: { serviceEnd: "2027-01-21", capturedOn: "2027-01-23", documentState: "supported", version: "1" },
  });
  rows.find(r => r.kind === "payment").data.bankEvidence = [
    { line: randomUUID(), allocation: randomUUID(), date: "2027-01-25", currency: "USD", amount: 80 },
  ];
}
// Simula la reanudación de instantáneas ya materializadas, con los identificadores del outbox.
const payload = JSON.stringify(rows).replaceAll("'", "''");
sql(
  "lc",
  "INSERT INTO public.lp_outbox(id,org,kind,source,payload) SELECT id,org,kind,source,data FROM " +
    "jsonb_to_recordset('" + payload + "'::jsonb) as t(id uuid,org uuid,kind text,source text,data jsonb)",
);
const cron = await trigger(cronSecret);
assert.equal(cron.status, 200);
assert.equal(cron.data.failed, 0);
assert.ok(cron.data.companies > 0);
const ids = rows.map((row) => "'" + row.id + "'").join(",");
for (const [db, table] of [["lc", "lp_outbox"], ["lp", "lc_proposals"]]) {
  assert.equal(
    Number(sql(db, "SELECT count(*) FROM public." + table + " WHERE id IN (" + ids + ") AND status='blocked'")),
    kinds.length,
  );
}
assert.equal((await trigger(cronSecret)).data.failed, 0);
assert.equal(count(), before);
console.log(
  "Contrato v1 · 17 clases de eventos, programación, acuses, permisos, colisión, rechazo y versiones. Diario intacto.",
);
