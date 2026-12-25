import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildRepPayload, type PagoContext } from "./helpers.ts";
import { resolverGruposTrasladoDr } from "./trasladoDr.ts";
import { verificarResumenProveedor } from "./resumenProveedor.ts";

const tasa = { type: "IVA", rate: 0, factor: "Tasa", base: 30, withholding: false };
const exento = { type: "IVA", rate: 0, factor: "Exento", base: 20, withholding: false };

function contexto(): PagoContext {
  const grupos = resolverGruposTrasladoDr([
    { tipo_iva: "tasa_0", total: 60 }, { tipo_iva: "exento", total: 40 },
  ]);
  if (!Array.isArray(grupos)) throw new Error(grupos);
  return {
    receptor: { legal_name: "PRUEBA", tax_id: "AAA010101AAA", tax_system: "601", address: { zip: "64000" } },
    fecha_pago: "2026-12-01", forma_pago: "03", moneda: "MXN", tipo_cambio: 1, monto: 50,
    documento_relacionado: {
      uuid: "11111111-1111-1111-1111-111111111111", moneda_dr: "MXN", tipo_cambio_dr: 1,
      num_parcialidad: 1, imp_saldo_ant: 100, imp_pagado: 50, imp_saldo_insoluto: 50,
      metodo_pago: "PPD", tasa_iva: 0, factor_iva: "Tasa", grupos_iva: grupos,
      total_factura: 100, subtotal_factura: 100, objeto_imp_dr: "02",
    },
  };
}

async function revisar(taxes: unknown, ctx = contexto()) {
  const tablas: string[] = [];
  const db = { from: (table: string) => {
    tablas.push(table);
    return { insert: () => Promise.resolve({ error: null }) };
  } };
  const response = await verificarResumenProveedor({
    ctx, facturaFacturapiId: "offline", pagoId: "pago", usuarioId: "usuario", organizationId: "org",
    facturapi: { invoices: { paymentSummary: async () => ({
      currency: "MXN", installment: 1, amount: 50, last_balance: 100, taxes,
    }) } },
    // SAFE-CAST: doble en memoria que sólo implementa la escritura de bitácora.
    supabase: db as unknown as Parameters<typeof verificarResumenProveedor>[0]["supabase"],
    json: (body, status) => Response.json(body, { status }),
  });
  assertEquals(tablas, response ? ["bitacora_actividad"] : []);
  return response;
}

Deno.test("REP parcial con IVA exento y tasa cero conserva ambas bases en cualquier orden", async () => {
  const ctx = contexto();
  const documento = buildRepPayload(ctx).complements[0].data[0].related_documents[0];
  assertEquals(documento.taxes, [tasa, exento]);
  assertEquals(await revisar([tasa, exento], ctx), null);
  assertEquals(await revisar([exento, tasa], ctx), null);
  assertEquals(await revisar([{ ...exento, rate: undefined }, tasa]), null);
  assertEquals(await revisar([tasa, { ...exento, rate: null }]), null);
  assertEquals(buildRepPayload(ctx).complements[0].data[0].related_documents[0], documento);
});

Deno.test("REP mixto bloquea bases cruzadas, grupos faltantes y resúmenes ambiguos", async () => {
  for (const taxes of [
    [{ ...exento, base: 30 }, { ...tasa, base: 20 }],
    [{ ...exento, base: 50 }], [tasa], [], undefined, null,
    [{ ...tasa, factor: undefined }, exento],
  ]) {
    assertEquals((await revisar(taxes))?.status, 422);
  }
});

Deno.test("REP no acepta duplicados reales, factores desconocidos ni exenciones inconsistentes", async () => {
  for (const taxes of [
    [tasa, tasa], [exento, exento], [tasa, { ...exento, rate: undefined }, exento],
    [tasa, { ...exento, rate: 0.16 }], [tasa, { ...exento, withholding: true }],
    [tasa, { ...exento, type: "ISR" }], [exento, { ...tasa, factor: "Cuota" }],
    [exento, { ...tasa, rate: undefined }], [exento, { ...tasa, factor: null }],
  ]) {
    assertEquals((await revisar(taxes))?.status, 503);
  }
});

Deno.test("REP simple admite el factor omitido histórico pero rechaza el factor contrario", async () => {
  for (const factor of ["Tasa", "Exento"] as const) {
    const ctx = contexto();
    ctx.documento_relacionado.grupos_iva = [{ tasa: 0, factor, importe: 100 }];
    const impuesto = { type: "IVA", rate: 0, base: 50 };
    assertEquals(await revisar([impuesto], ctx), null);
    const contrario = factor === "Tasa" ? "Exento" : "Tasa";
    assertEquals((await revisar([{ ...impuesto, factor: contrario }], ctx))?.status, 422);
  }
});
