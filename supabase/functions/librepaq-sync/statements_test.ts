import { strict as assert } from "node:assert";
import { org, id, samplePdf, pdf } from "./foreignPdf.fixture.ts";
import { pdfSupport } from "./pdf.ts";
import { type Link, type SupabaseClient } from "./client.ts";
import { maskedAccounts, sendVersion, statementRequest } from "./statements.ts";

const link: Link = {
  org, company: "demo", credential: "test", state: "paused", rfc: "AAA010101AAA", cutoff: "2026-01-01",
  modified_at: "", revision: 1, suspended: false, remote_suspended: false, cursor_seq: 0, conciliacion_2027: true,
};
const job = {
  company: "demo", rfc: link.rfc, binding: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  statement: { org, id, version: 1, support: (await pdfSupport(pdf()))!, status: "received", from: "2026-10-01" },
  file: btoa(samplePdf()), lease: "local",
};
const receivedAt = "2026-12-20T16:00:00.234572+00:00";
const receipt = { ...job.statement, receivedAt };

Deno.test("El PDF se comparte en pausa, los cambios se transmiten por versión sin repetir el archivo", async () => {
  const result = await sendVersion(job, link, async (_link, path, body) => {
    assert.equal(path, "bank-statements");
    assert.ok(body instanceof FormData);
    assert.deepEqual(JSON.parse(String(body.get("statement"))), job.statement);
    const original = body.get("file");
    assert.ok(original instanceof Blob);
    assert.equal(await original.text(), samplePdf());
    return receipt;
  });
  assert.equal(result, receivedAt);
  const statement = { ...job.statement, version: 2, status: "review", lines: [] };
  assert.equal(await sendVersion({ ...job, file: null, statement }, link, (_l, _p, body) => {
    assert.deepEqual(body, statement);
    return Promise.resolve({ ...statement, receivedAt });
  }), receivedAt);
});
Deno.test("Revocación, suspensión, cambio de destinatario o contenido detienen el envío", async () => {
  let sent = 0;
  const send = () => Promise.resolve(++sent);
  for (
    const change of [
      { org: id }, { state: "revoked" }, { state: "connecting" }, { company: "otra" }, { rfc: "OTRA" },
      { suspended: true }, { remote_suspended: true }, { credential: "otra" }, { conciliacion_2027: false },
      { cutoff: "2027-01-01" },
    ]
  ) await assert.rejects(sendVersion(job, { ...link, ...change }, send), /LC_SUSPENDED/);
  await assert.rejects(sendVersion({ ...job, file: btoa(samplePdf("otro")) }, link, send), /LC_INVALID/);
  assert.equal(sent, 0);
});
Deno.test("Un acuse ajeno, incompleto o anterior nunca avanza la versión", async () => {
  for (
    const change of [
      { id: org }, { version: 0 }, { status: "verified" }, { support: null }, { receivedAt: "ayer" },
    ]
  ) {
    await assert.rejects(sendVersion(job, link, () => Promise.resolve({ ...receipt, ...change })), /LC_BANK_RECEIPT/);
  }
});
Deno.test("Un operador sin permisos no puede provocar ni consultar un reenvío", async () => {
  const db = {} as SupabaseClient;
  const user = { rpc: () => Promise.resolve({ data: null, error: {} }) } as unknown as SupabaseClient;
  await assert.rejects(statementRequest(db, user, { id, cuenta: org }), /tesorería/);
  await assert.rejects(statementRequest(db, user, { id, cuenta: "" }), /Selecciona/);
});
Deno.test("Sólo se publican moneda, banco, clave y cuatro dígitos de la cuenta", () => {
  const base = { id, banco: "Banco BASE", numero_cuenta: "123-456-789", moneda: "USD" };
  assert.deepEqual(maskedAccounts([base, { ...base, numero_cuenta: null }, { ...base, banco: "otro" }]), [
    { bankId: id, bank: "BASE", currency: "USD", last4: "6789" },
  ]);
});
