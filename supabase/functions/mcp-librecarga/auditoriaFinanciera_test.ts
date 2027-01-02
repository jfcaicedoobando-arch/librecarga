import assert from "node:assert/strict";
import { auditarFiscalEmbarque, conciliarEmbarque, conAuditoriaFinanciera, cotejarFiscal } from "./auditoriaFinanciera.ts";

const embarque = "11111111-1111-4111-8111-111111111111";
const factura = "22222222-2222-4222-8222-222222222222";
const pago = "33333333-3333-4333-8333-333333333333";
const uuid = "44444444-4444-4444-8444-444444444444";
const rep = "55555555-5555-4555-8555-555555555555";
const fecha = "2026-04-20";
const datos = {
  embarque, expediente: "ELIMP00837", factura, folio: "837", fecha, metodo: null, uuid: null,
  moneda: "USD", importe: "3305", estado: "Pagada", ejercicioRep: 2026,
  pagos: [{ id: pago, fecha: "2026-06-04", importe: "3305", moneda: "USD", estadoRep: "NoAplica", uuidRep: null }],
  interno: { acceso: pago, org: "00000000-0000-0000-0000-000000000001", habilitado: true,
    company: "pruebas", cutoff: "2026-01-01", revision: 1, clienteRfc: "ABC010101AA1", emisorRfc: "XYZ010101BB1" },
};
const doc = { uuid, folio: "837", issued: fecha, issuer: "XYZ010101BB1", recipient: "ABC010101AA1", type: "I",
  method: "PPD", currency: "USD", total: "3305.00", satStatus: "VIGENTE", satCheckedAt: null,
  superseded: false, payments: [], paymentCount: 0 };
const aplicacion = { invoice: uuid, paid_on: "2026-06-04", paid: "3305", unit: "USD", balance: "0" };
const complemento = { ...doc, uuid: rep, folio: "999", type: "P", paymentCount: 1, payments: [aplicacion] };
const pagina = (args: Record<string,unknown>, rows: unknown[], opts?: { nextCursor?: string; company?: string; status?: string }) => ({
  scope: { company: opts?.company ?? "pruebas", kind: "traditional", year: args.year,
    fromPeriod: args.fromPeriod, toPeriod: args.toPeriod },
  coverage: { source: "vault", status: opts?.status ?? "complete" },
  dataVersion: "a".repeat(64), nextCursor: opts?.nextCursor ?? null, rows,
});

Deno.test("el cotejo histórico localiza REP por UUID, conserva NoAplica de origen y separa candidato", async () => {
  let referencias = 0;
  const r = await cotejarFiscal(datos, () => (_name, args) => {
    referencias++;
    if (args.type === "I") return Promise.resolve(pagina(args, [doc]));
    assert.deepEqual(args.counterparty, "ABC010101AA1");
    if (!args.cursor) {
      return Promise.resolve(pagina(args, [{ ...complemento,
        payments: [{ ...aplicacion, invoice: rep }] }], { nextCursor: "cursor" }));
    }
    assert.deepEqual(args.dataVersion, "a".repeat(64));
    return Promise.resolve(pagina(args, [complemento]));
  });
  assert.deepEqual(referencias, 3);
  assert.deepEqual(r.coincidencia, "candidato");
  assert.deepEqual(r.diferencias, ["uuid_faltante", "metodo", "pago_no_aplica_en_ppd"]);
  assert.deepEqual(r.aplicaciones.map(x => x.uuid), [rep]);
  assert.deepEqual(datos.pagos[0].estadoRep, "NoAplica");
});

Deno.test("recorre detalle de REP truncado sin utilizar el resumen como ausencia", async () => {
  const r = await cotejarFiscal({ ...datos, uuid }, () => (_name, args) => {
    if (args.type === "I") return Promise.resolve(pagina(args, [doc]));
    if (args.detail) {
      assert.deepEqual(args.uuid, rep);
      return Promise.resolve(pagina(args, [aplicacion, { ...aplicacion, invoice: rep }]));
    }
    return Promise.resolve(pagina(args, [{ ...complemento, paymentCount: 2, payments: [] }]));
  });
  assert.deepEqual(r.aplicaciones.map(x => x.uuid), [rep]);
  assert.deepEqual(r.coincidencia, "uuid");
});

Deno.test("cobertura parcial y empresa distinta no dejan declarar ausencia de REP", async () => {
  const r = await cotejarFiscal(datos, () => (_name, args) =>
    Promise.resolve(args.type === "I" ? pagina(args, [doc]) : pagina(args, [], { status: "partial" })));
  assert.deepEqual(r.rep, "parcial");
  assert.deepEqual(r.consulta, "parcial");
  const ajena = await cotejarFiscal(datos, () => (_name, args) => Promise.resolve(pagina(args, [doc], { company: "otra" })));
  assert.deepEqual(ajena.consulta, "parcial");
  assert.deepEqual(ajena.documento, undefined);
});

Deno.test("el lector sin delegación no devuelve información de autenticación", async () => {
  const r = await conAuditoriaFinanciera(() => Promise.resolve({ data: { ...datos,
    interno: { ...datos.interno, habilitado: false } } }))("hash", "lectura", { nombre: auditarFiscalEmbarque.name });
  assert.ok(!Object.hasOwn(r.data!, "interno"));
  assert.deepEqual((r.data?.boveda as { consulta: string }).consulta, "sin_delegacion");
});

Deno.test("un candidato bancario enlaza al extracto y no contiene una aplicación", () => {
  const r = conciliarEmbarque.salida({ corte: fecha, zonaHoraria: "America/Mexico_City", total: 1, siguienteCursor: null,
    resumen: { id: embarque, expediente: "ELIMP00837", inicioBusqueda: fecha, finBusqueda: fecha },
    filas: [{ tipo: "candidato", id: pago, fecha, importe: "-174.40", moneda: "USD", cuenta: embarque,
      statementId: factura, version: 2, fuente: "referencia_extracto", referencia: "031G527235",
      pago, "secreto": "interno" }] }, "https://librecarga.com");
  const [f] = r.filas as Record<string, unknown>[];
  assert.deepEqual(f.tipo, "candidato");
  assert.deepEqual(new URL(String(f.url)).searchParams.get("linea"), pago);
  assert.ok(!Object.hasOwn(f, "pago"));
  assert.ok(!Object.hasOwn(f, "secreto"));
});
