import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { acreditarParcialidadCancelada } from "./parcialidadCancelada.ts";
import { calculoLocalRep, verificarResumenProveedor, type ResumenRemoto } from "./resumenProveedor.ts";
import { buildRepPayload, type PagoContext } from "./helpers.ts";
import type { FacturapiInvoiceLike } from "../_shared/facturapiSdk.ts";

type Row = Record<string, unknown>;
const facturaUuid = "32EAFC43-DCAC-499A-9624-84261750897B";
const repUuid = "0ADD2E94-09AB-4B04-93BE-01455544E174";
const org = "empresa-prueba";
const pagoId = "pago-actual";
const facturaRemota = "factura-remota-prueba";
const cancelado: Row = {
  id: "pago-cancelado", factura_id: "factura-prueba", organization_id: org, ambiente: "live",
  estado_rep: "Cancelado", rep_cancellation_status: "accepted", uuid_rep: repUuid,
  facturapi_rep_id: "rep-remoto-prueba", timbrado_rep_en: "2026-09-08T16:28:01Z",
  rep_cancelado_en: "2026-09-09T16:30:09Z", deleted_at: "2026-12-21T20:33:40Z",
  monto_aplicado_factura: 17910,
};

function fixture(rows: Row[] = [cancelado], errorAt?: "pago" | "factura" | "cancelados", remotoCambio: Row = {}) {
  const tables: Record<string, Row[]> = {
    pagos_factura: [{ id: pagoId, factura_id: "factura-prueba", organization_id: org,
      created_at: "2026-10-02T16:22:06Z", estado_rep: "Error", deleted_at: null,
      facturapi_rep_id: null, uuid_rep: null, monto_aplicado_factura: 17372.70 }, ...structuredClone(rows)],
    facturas: [{ id: "factura-prueba", organization_id: org, uuid_fiscal: facturaUuid,
      facturapi_id: facturaRemota, moneda: "USD", total: 17910, ambiente: "live",
      evaluacion_fiscal: null, deleted_at: null }],
  };
  const bitacora: Row[] = [];
  const reads: Array<{ table: string; filters: Array<[string, unknown]>; range?: number[] }> = [];
  const from = (table: string) => {
    const conditions: Array<(row: Row) => boolean> = [];
    const filters: Array<[string, unknown]> = [];
    let range: number[] | undefined;
    const resolve = (one = false) => {
      reads.push({ table, filters: [...filters], range });
      const stage = table === "facturas" ? "factura" : one ? "pago" : "cancelados";
      if (errorAt === stage) return Promise.resolve({ data: null, error: { message: "fallo simulado" } });
      let found = (tables[table] ?? []).filter(row => conditions.every(check => check(row)))
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
      if (range) found = found.slice(range[0], range[1] + 1);
      return Promise.resolve({ data: one ? found[0] ?? null : structuredClone(found), error: null });
    };
    const q = {
      select: (_cols: string) => q,
      eq: (key: string, value: unknown) => {
        filters.push([key, value]); conditions.push(row => row[key] === value); return q;
      },
      is: (key: string, value: null) => {
        filters.push([key, value]); conditions.push(row => row[key] == null); return q;
      },
      not: (key: string, _operator: string, _value: null) => {
        conditions.push(row => row[key] != null); return q;
      },
      lte: (key: string, value: string) => {
        conditions.push(row => Date.parse(String(row[key])) <= Date.parse(value)); return q;
      },
      order: (_key: string, _options: unknown) => q,
      range: (start: number, end: number) => { range = [start, end]; return resolve(); },
      maybeSingle: () => resolve(true),
      insert: (row: Row) => {
        assertEquals(table, "bitacora_actividad"); bitacora.push(row); return Promise.resolve({ error: null });
      },
    };
    return q;
  };
  // SAFE-CAST: doble limitado a lecturas y bitácora; no ofrece update ni RPC de emisión.
  const supabase = { from } as unknown as Parameters<typeof acreditarParcialidadCancelada>[0]["supabase"];
  const consultas: string[] = [];
  const consultarRep = (id: string): Promise<FacturapiInvoiceLike> => {
    consultas.push(id);
    const rep = rows.find(row => row.facturapi_rep_id === id);
    return Promise.resolve({ id, uuid: String(rep?.uuid_rep), type: "P", status: "canceled",
      cancellation_status: "accepted", date: "2026-09-08T16:28:01Z", livemode: true,
      complements: [{ type: "pago", data: [{ related_documents: [{ uuid: facturaUuid,
        currency: "USD", installment: rep?.numero ?? 1 }] }] }], ...remotoCambio });
  };
  return { supabase, tables, bitacora, reads, consultarRep, consultas };
}

function contexto(): PagoContext {
  return {
    receptor: { legal_name: "EMPRESA PRUEBA", tax_id: "AAA010101AAA", tax_system: "601", address: { zip: "64000" } },
    fecha_pago: "2026-08-31", forma_pago: "03", moneda: "USD", tipo_cambio: 17.0427, monto: 17372.70,
    documento_relacionado: {
      uuid: facturaUuid, moneda_dr: "USD", tipo_cambio_dr: 1, num_parcialidad: 1,
      imp_saldo_ant: 17372.70, imp_pagado: 17372.70, imp_saldo_insoluto: 0, metodo_pago: "PPD",
      tasa_iva: 0.16, factor_iva: "Tasa", objeto_imp_dr: "02",
      grupos_iva: [{ tasa: 0, factor: "Exento", importe: 17475 }, { tasa: 0.16, factor: "Tasa", importe: 375 }],
      subtotal_factura: 17850, total_factura: 17910,
    },
  };
}

function resumen(ctx: PagoContext): ResumenRemoto {
  // Saldos y bases capturados en la bitácora de F1015; receptor/IDs remotos son ficticios.
  const taxes = [{ type: "IVA" as const, rate: 0, base: 16950.75, withholding: false },
    { type: "IVA" as const, rate: 0.16, base: 363.75, withholding: false }];
  assertEquals(calculoLocalRep(ctx).taxes, [
    { ...taxes[0], factor: "Exento" }, { ...taxes[1], factor: "Tasa" },
  ]);
  return { installment: 2, uuid: facturaUuid, currency: "USD", total: 17910,
    last_balance: 17372.70, amount: 17372.70, taxes };
}

async function acreditar(db: ReturnType<typeof fixture>, remota = 2) {
  return acreditarParcialidadCancelada({ supabase: db.supabase, pagoId, organizationId: org,
    facturaRemota, uuidFactura: facturaUuid, moneda: "USD", totalFactura: 17910, local: 1, remota,
    consultarRep: db.consultarRep });
}

async function verificar(db: ReturnType<typeof fixture>, ctx: PagoContext, remoto = resumen(ctx)) {
  let emisiones = 0;
  const response = await verificarResumenProveedor({ supabase: db.supabase, ctx, pagoId,
    organizationId: org, facturaFacturapiId: facturaRemota, usuarioId: "usuario-prueba",
    facturapi: { invoices: { paymentSummary: () => Promise.resolve(remoto),
      retrieve: db.consultarRep,
      create: () => { emisiones++; throw new Error("Prohibido timbrar en esta prueba"); } } },
    json: (body, status = 200) => Response.json(body, { status }),
  });
  assertEquals(emisiones, 0);
  return response;
}

Deno.test("F1015: sólo cambia la parcialidad 1→2; conserva cobros y saldos sin timbrar", async () => {
  const db = fixture();
  const beforeTables = structuredClone(db.tables);
  const ctx = contexto();
  const before = structuredClone(ctx);
  assertEquals(await verificar(db, ctx), null);
  before.documento_relacionado.num_parcialidad = 2;
  assertEquals(ctx, before);
  assertEquals(db.tables, beforeTables);
  const payload = buildRepPayload(ctx).complements[0].data[0].related_documents[0];
  assertEquals([payload.installment, payload.last_balance, payload.amount], [2, 17372.70, 17372.70]);
  assertEquals(db.bitacora[0].accion, "facturapi_rep_parcialidad_conciliada");
  assertEquals(db.bitacora[0].detalles, { parcialidad_local: 1, parcialidad_proveedor: 2, rep_cancelados: [repUuid] });
});

Deno.test("el SDK puede entregar la fecha del REP cancelado como Date", async () => {
  const db = fixture([cancelado], undefined, { date: new Date("2026-09-08T16:28:01Z") });
  const ctx = contexto();
  assertEquals(await verificar(db, ctx), null);
  assertEquals(ctx.documento_relacionado.num_parcialidad, 2);
  assertEquals(db.bitacora[0].accion, "facturapi_rep_parcialidad_conciliada");
});

Deno.test("una fecha remota inválida conserva el bloqueo y registra el motivo", async () => {
  const db = fixture([cancelado], undefined, { date: new Date(NaN) });
  const ctx = contexto();
  const before = structuredClone(ctx);
  assertEquals((await verificar(db, ctx))?.status, 422);
  assertEquals(ctx, before);
  assertEquals(db.bitacora.length, 1);
  assertEquals(db.bitacora[0].accion, "facturapi_rep_resumen_divergente");
  const detalles = db.bitacora[0].detalles as Record<string, unknown>;
  assertEquals(detalles.motivo_conciliacion, "fecha_remota_invalida");
});

for (const deleted_at of [null, "2026-12-21T20:33:40Z"]) {
  Deno.test(`el histórico cancelado acredita el folio sin restaurar: deleted_at=${deleted_at}`, async () => {
    const db = fixture([{ ...cancelado, deleted_at }]);
    assertEquals(await acreditar(db), [repUuid]);
    assertEquals(db.tables.pagos_factura[1].deleted_at, deleted_at);
  });
}

for (const cambio of [
  { organization_id: "empresa-ajena" }, { factura_id: "factura-ajena" }, { ambiente: "sandbox" },
  { estado_rep: "Timbrado" }, { rep_cancellation_status: "pending" }, { uuid_rep: null },
  { facturapi_rep_id: "PENDING:claim" }, { timbrado_rep_en: "2026-11-01T00:00:00Z" },
  { rep_cancelado_en: null }, { rep_cancelado_en: "2026-01-01T00:00:00Z" },
]) {
  Deno.test(`histórico no acreditado no desbloquea: ${JSON.stringify(cambio)}`, async () => {
    const db = fixture([{ ...cancelado, ...cambio }]);
    const ctx = contexto();
    const before = structuredClone(ctx);
    assertEquals((await verificar(db, ctx))?.status, 422);
    assertEquals(ctx, before);
  });
}

Deno.test("UUID duplicado no acredita dos parcialidades", async () => {
  const db = fixture([cancelado, { ...cancelado, id: "duplicado" }]);
  assertEquals(await acreditar(db, 3), null);
  assertEquals(await acreditar(db, 2), [repUuid]);
});

Deno.test("más o menos cancelaciones que la diferencia conservan el bloqueo", async () => {
  assertEquals(await acreditar(fixture([])), null);
  assertEquals(await acreditar(fixture(), 3), null);
  assertEquals(await acreditar(fixture([cancelado,
    { ...cancelado, id: "otro", uuid_rep: "11111111-2222-4333-8444-555555555555" }])), null);
});

Deno.test("el histórico se pagina hasta terminar, también con respuestas cortas", async () => {
  const rows = Array.from({ length: 101 }, (_, i) => ({ ...cancelado, id: `rep-${String(i).padStart(3, "0")}`,
    uuid_rep: `${String(i).padStart(8, "0")}-2222-4333-8444-555555555555`,
    facturapi_rep_id: `remoto-${i}`, numero: i + 1 }));
  const db = fixture(rows);
  assertEquals((await acreditar(db, 102))?.length, 101);
  assertEquals(db.reads.filter(r => r.range).map(r => r.range), [[0, 99], [100, 199], [101, 200]]);
});

for (const cambio of [
  { last_balance: 17370 }, { amount: 17370 }, { currency: "MXN" }, { total: 17911 },
  { uuid: "11111111-2222-4333-8444-555555555555" }, { taxes: [] }, { taxes: undefined },
  { taxes: [{ type: "IVA" as const, rate: 0.16, base: 300 }] },
]) {
  Deno.test(`ninguna diferencia monetaria/identidad se oculta: ${JSON.stringify(cambio)}`, async () => {
    const db = fixture();
    const ctx = contexto();
    const before = structuredClone(ctx);
    assertEquals((await verificar(db, ctx, { ...resumen(ctx), ...cambio }))?.status, 422);
    assertEquals(ctx, before);
    assertEquals(db.reads.length, 0);
  });
}

for (const errorAt of ["pago", "factura", "cancelados"] as const) {
  Deno.test(`falla al leer ${errorAt}: 503 sin ajustar ni timbrar`, async () => {
    const db = fixture([cancelado], errorAt);
    const ctx = contexto();
    const before = structuredClone(ctx);
    assertEquals((await verificar(db, ctx))?.status, 503);
    assertEquals(ctx, before);
  });
}

for (const cambio of [{ organization_id: "empresa-ajena" }, { evaluacion_fiscal: {} },
  { facturapi_id: "remoto-ajeno" }, { uuid_fiscal: "uuid-ajeno" }]) {
  Deno.test(`no evade el padre ni la validación RESICO: ${JSON.stringify(cambio)}`, async () => {
    const db = fixture();
    Object.assign(db.tables.facturas[0], cambio);
    assertEquals(await acreditar(db), null);
  });
}

for (const cambio of [
  { status: "valid" }, { cancellation_status: "pending" }, { uuid: "uuid-ajeno" }, { type: "I" },
  { livemode: false }, { date: "2026-11-01T00:00:00Z" }, { complements: [] },
  { complements: [{ type: "pago", data: [{ related_documents: [{ uuid: "uuid-ajeno", currency: "USD", installment: 1 }] }] }] },
  { complements: [{ type: "pago", data: [{ related_documents: [{ uuid: facturaUuid, currency: "USD", installment: 2 }] }] }] },
]) {
  Deno.test(`el proveedor debe confirmar identidad, cancelación y número: ${JSON.stringify(cambio)}`, async () => {
    const db = fixture([cancelado], undefined, cambio);
    assertEquals((await verificar(db, contexto()))?.status, 422);
    assertEquals(db.consultas, ["rep-remoto-prueba"]);
  });
}

Deno.test("fallo del proveedor al verificar el cancelado mantiene 503 y la parcialidad original", async () => {
  const db = fixture();
  db.consultarRep = () => Promise.reject(new Error("proveedor no disponible"));
  const ctx = contexto();
  assertEquals((await verificar(db, ctx))?.status, 503);
  assertEquals(ctx.documento_relacionado.num_parcialidad, 1);
});