import { strict as assert } from "node:assert";
import { org, id, samplePdf, pdf } from "./foreignPdf.fixture.ts";
import { pdfSupport } from "./pdf.ts";
import { type Link, request, type SupabaseClient } from "./client.ts";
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

Deno.test("Sólo los POST de estados declaran el modo documental, sin forzar el límite de multipart", async () => {
  const fetch = globalThis.fetch, get = Deno.env.get;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    const calls: string[] = [];
    globalThis.fetch = (url, options) => {
      const path = new URL(String(url)).pathname;
      const headers = new Headers(options?.headers);
      const bank = path === "/v1/bank-statements" && options?.method === "POST";
      calls.push(path);
      assert.equal(headers.get("x-lc-bank-mode"), bank ? "document" : null);
      if (!bank) return Promise.resolve(Response.json({ ok: true }));
      if (options?.body instanceof FormData) {
        assert.equal(headers.has("content-type"), false);
        assert.equal(options.body.has("file"), true);
        return Promise.resolve(Response.json(receipt));
      }
      assert.equal(headers.get("content-type"), "application/json");
      const lectura = JSON.parse(String(options?.body));
      assert.equal(lectura.version, 3);
      assert.equal("file" in lectura, false);
      return Promise.resolve(Response.json({ ...lectura, receivedAt }));
    };
    assert.equal(await sendVersion(job, link), receivedAt);
    const statement = { ...job.statement, version: 3, status: "verified" };
    assert.equal(await sendVersion({ ...job, statement, file: null }, link), receivedAt);
    await request(link, "bank-accounts", { org, accounts: [] });
    await request(link, "document-capabilities");
    await request(link, "bank-statements");
    assert.deepEqual(calls, ["/v1/bank-statements", "/v1/bank-statements", "/v1/bank-accounts",
      "/v1/document-capabilities", "/v1/bank-statements"]);
  } finally {
    globalThis.fetch = fetch;
    Deno.env.get = get;
  }
});

Deno.test("La capacidad, permisos e identidad se vuelven a comprobar en cada reintento de Tesorería", async () => {
  const fetch = globalThis.fetch, get = Deno.env.get;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    for (const motivo of ["anterior", "lectura anterior", "rol", "revocado", "rotada", "retiro", "otro",
      "acuse perdido", "receptor sin fecha", "receptor con fecha"]) {
      const paths: string[] = [];
      const local = { ...link };
      const fecha = motivo.startsWith("receptor ");
      const statement = fecha ? { ...job.statement, status: "verified", version: 3, lines: [{ settlementDate: "2026-10-02" }] }
        : motivo === "lectura anterior" ? { ...job.statement, status: "verified", version: 3 } : job.statement;
      let reserva = true, permitido = true, retirado = false;
      const resultados: unknown[] = [];
      const db = {
        from: () => {
          const q = { select: () => q, eq: () => q, single: () => ({ data: { ...local } }),
            maybeSingle: () => ({ data: { valor: local.rfc } }) };
          return q;
        },
        rpc(name: string, input: Record<string, unknown>) {
          if (name === "banco_estado_pdf") {
            return { data: { ...statement, status: retirado ? "withdrawn" : statement.status }, error: !permitido };
          }
          if (name === "lp_bank_next") {
            const data = reserva ? { ...job, statement, file: statement.version === 1 ? job.file : null } : null;
            reserva = false;
            return { data };
          }
          assert.equal(name, "lp_bank_ack");
          resultados.push(input.p_received);
          return { data: true };
        },
      } as unknown as SupabaseClient;
      globalThis.fetch = (url, options) => {
        const path = new URL(String(url)).pathname;
        paths.push(path);
        if (path === "/v1/document-capabilities") {
          permitido = motivo !== "rol";
          retirado = motivo === "retiro";
          if (motivo === "revocado") local.state = "revoked";
          if (motivo === "rotada") local.credential = "otra";
          return Promise.resolve(Response.json({
            ...link, company: motivo === "otro" ? "ajena" : link.company, bankStatements: 1,
            bankDocuments: motivo.endsWith("anterior") ? undefined : 1,
            bankSettlementDate: motivo === "receptor con fecha" ? 1 : undefined,
          }));
        }
        if (fecha) assert.deepEqual(JSON.parse(String(options?.body)), statement);
        return Promise.resolve(Response.json({ ...statement, receivedAt }));
      };
      const enviar = () => statementRequest(db, db, { id, cuenta: org });
      if (motivo === "rol") await assert.rejects(enviar(), /tesorería/);
      else await enviar();
      const aceptado = motivo === "acuse perdido" || motivo === "receptor con fecha";
      assert.deepEqual(paths, aceptado ? ["/v1/document-capabilities", "/v1/bank-statements"] : ["/v1/document-capabilities"]);
      assert.deepEqual(resultados, [aceptado ? receivedAt : null]);
    }
  } finally {
    globalThis.fetch = fetch;
    Deno.env.get = get;
  }
});
