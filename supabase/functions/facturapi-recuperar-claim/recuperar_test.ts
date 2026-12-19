/**
 * v13.303.3 — Cobertura pura de `recuperar.ts` (FIX-04.1).
 *
 * Validamos las ramas de `validarClaim` que gobiernan si un claim
 * `PENDING:<uuid>` puede recuperarse o hay que esperar la ventana de gracia.
 */
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import {
  MIN_EDAD_MINUTOS, validarClaim, buscarCfdiPorExternalId,
  liberarClaim, liberarClaimPago, promoverNc, liberarClaimNc,
  type FacturaRow, type NotaCreditoRow as NcRow, type PagoRow,
} from "./recuperar.ts";
import { MIN_EDAD_LIBERACION_MINUTOS } from "../_shared/timbradoPendiente.ts";

const baseFactura: FacturaRow = {
  id: "00000000-0000-0000-0000-000000000001",
  organization_id: "00000000-0000-0000-0000-000000000010",
  facturapi_id: null,
  facturapi_claim_at: null,
  serie: "A",
  numero: null,
};

Deno.test("validarClaim: sin PENDING responde no_pending (200)", async () => {
  const r = validarClaim({ ...baseFactura, facturapi_id: "abc123" });
  assert(r.response, "debe responder inmediatamente");
  assertEquals(r.response!.status, 200);
  const json = await r.response!.json();
  assertEquals(json.outcome, "no_pending");
});

Deno.test("validarClaim: PENDING reciente responde too_early (425)", async () => {
  const claimAt = new Date(Date.now() - 60_000).toISOString(); // 1 min
  const r = validarClaim({
    ...baseFactura,
    facturapi_id: "PENDING:aaa",
    facturapi_claim_at: claimAt,
  });
  assert(r.response, "debe bloquear por gracia");
  assertEquals(r.response!.status, 425);
  const json = await r.response!.json();
  assertEquals(json.outcome, "too_early");
});

Deno.test("validarClaim: PENDING con edad >= umbral autoriza recuperación", () => {
  const claimAt = new Date(Date.now() - (MIN_EDAD_MINUTOS + 1) * 60_000).toISOString();
  const r = validarClaim({
    ...baseFactura,
    facturapi_id: "PENDING:bbb",
    facturapi_claim_at: claimAt,
  });
  assertEquals(r.response, undefined);
  assertEquals(r.claimTag, "PENDING:bbb");
  assert(r.edadMin >= MIN_EDAD_MINUTOS);
});

Deno.test("validarClaim: PENDING sin claim_at trata edad como infinita (autoriza)", () => {
  const r = validarClaim({
    ...baseFactura,
    facturapi_id: "PENDING:ccc",
    facturapi_claim_at: null,
  });
  assertEquals(r.response, undefined);
  assertEquals(Number.isFinite(r.edadMin), false);
});

// ── Ola 5 · RG4-4 — recuperación de claims en notas de crédito ──────────

const baseNc: NcRow = {
  id: "nc-1",
  organization_id: "org-1",
  facturapi_id: "PENDING:nc-1",
  facturapi_claim_at: new Date(Date.now() - 10 * 60_000).toISOString(),
  serie: "NC",
  folio: "BORRADOR-1",
};

const ncUser = { id: "user-1", email: "u@example.com" };

/** Simula update().eq().lt().select().maybeSingle() + el insert de bitácora, sin red. */
function makeFakeNcSupabase(row: { id: string; facturapi_id: string | null; facturapi_claim_at: string | null; facturapi_pendiente_id?: string | null; facturapi_pendiente_at?: string | null }) {
  const state: Record<string, unknown> = { ...row };
  const bitacora: Array<Record<string, unknown>> = [];
  let ltCalls = 0;
  const builder = {
    _patch: null as Record<string, unknown> | null,
    _match: true,
    update(patch: Record<string, unknown>) { this._patch = patch; return this; },
    eq(col: string, val: unknown) { if (state[col] !== val) this._match = false; return this; },
    lt(col: string, val: string) {
      ltCalls += 1;
      const cur = state[col];
      if (!(typeof cur === "string" && cur < val)) this._match = false;
      return this;
    },
    select() { return this; },
    async maybeSingle() {
      if (this._match && this._patch) {
        Object.assign(state, this._patch);
        return { data: { id: state.id }, error: null };
      }
      return { data: null, error: null };
    },
    async insert(payload: Record<string, unknown>) { bitacora.push(payload); return { error: null }; },
  };
  return {
    state,
    bitacora,
    getLtCalls: () => ltCalls,
    supabase: { from: () => builder } as unknown as SupabaseClient,
  };
}

Deno.test("validarClaim: acepta una fila de NC y rotula la entidad en no_pending", async () => {
  const r = validarClaim({ facturapi_id: "fac_real", facturapi_claim_at: null }, "nota de crédito");
  assert(r.response, "debe responder inmediatamente");
  const json = await r.response!.json();
  assertEquals(json.outcome, "no_pending");
  assertStringIncludes(json.message, "nota de crédito");
});

Deno.test("promoverNc: adopta el CFDI timbrado en FacturAPI y limpia el claim", async () => {
  const { state, supabase } = makeFakeNcSupabase({
    id: baseNc.id, facturapi_id: baseNc.facturapi_id, facturapi_claim_at: baseNc.facturapi_claim_at!,
  });
  const res = await promoverNc({
    supabase, nc: baseNc, claimTag: "PENDING:nc-1", user: ncUser,
    match: {
      id: "fac_real_1", uuid: "UUID-NC-1", folio_number: 7, series: "NC",
      external_id: "PENDING:nc-1", status: "valid", date: "2026-08-18T12:00:00.000Z",
    },
    apiKey: "", ambiente: "test",
  });
  assertEquals(res.status, 200);
  const json = await res.json();
  assertEquals(json.outcome, "promovido");
  assertEquals(json.facturapi_id, "fac_real_1");
  assertEquals(state.facturapi_id, "fac_real_1");
  assertEquals(state.facturapi_claim_at, null);
});

Deno.test("promoverNc: 409 claim_perdido si el claim cambió antes de persistir", async () => {
  const { supabase } = makeFakeNcSupabase({
    id: baseNc.id, facturapi_id: "OTRO_TAG", facturapi_claim_at: baseNc.facturapi_claim_at!,
  });
  const res = await promoverNc({
    supabase, nc: baseNc, claimTag: "PENDING:nc-1", user: ncUser,
    match: { id: "fac_real_2", uuid: "UUID-NC-2", folio_number: 1, series: "NC" },
    apiKey: "", ambiente: "test",
  });
  assertEquals(res.status, 409);
  const json = await res.json();
  assertEquals(json.outcome, "claim_perdido");
});

// P0-A.5 — la ventana segura es de 60 min (FacturAPI recupera el timbre ~50 min).
Deno.test("liberarClaimNc: NO libera dentro de la ventana de recuperación", async () => {
  for (const edad of [5, 30, 59]) {
    const { state, supabase } = makeFakeNcSupabase({ id: baseNc.id, facturapi_id: baseNc.facturapi_id, facturapi_claim_at: baseNc.facturapi_claim_at! });
    const res = await liberarClaimNc({ supabase, nc: baseNc, claimTag: "PENDING:nc-1", edadMin: edad, user: ncUser });
    assertEquals((await res.json()).outcome, "sin_cambios", `edad ${edad} min`);
    assertEquals(state.facturapi_id, baseNc.facturapi_id);
  }
});

Deno.test("liberarClaimNc: libera cuando el claim exacto supera la ventana segura", async () => {
  const viejo = new Date(Date.now() - 90 * 60_000).toISOString();
  const { state, supabase } = makeFakeNcSupabase({ id: baseNc.id, facturapi_id: baseNc.facturapi_id, facturapi_claim_at: viejo });
  const res = await liberarClaimNc({ supabase, nc: baseNc, claimTag: "PENDING:nc-1", edadMin: 61, user: ncUser });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).outcome, "liberado");
  assertEquals([state.facturapi_id, state.facturapi_claim_at], [null, null]);
});

Deno.test("liberarClaimNc: sin_cambios si el claim ya no coincide", async () => {
  const { supabase } = makeFakeNcSupabase({ id: baseNc.id, facturapi_id: "OTRO_TAG", facturapi_claim_at: baseNc.facturapi_claim_at! });
  const res = await liberarClaimNc({ supabase, nc: baseNc, claimTag: "PENDING:nc-1", edadMin: 61, user: ncUser });
  assertEquals((await res.json()).outcome, "sin_cambios");
});

Deno.test("liberarClaimNc: fallo remoto confirmado omite filtro de edad y limpia pendientes", async () => {
  const reciente = new Date(Date.now() - 4 * 60_000).toISOString();
  const { state, bitacora, getLtCalls, supabase } = makeFakeNcSupabase({
    id: baseNc.id, facturapi_id: "PENDING:nc-1", facturapi_claim_at: reciente,
    facturapi_pendiente_id: "inv_pend", facturapi_pendiente_at: reciente,
  });
  const res = await liberarClaimNc({
    supabase, nc: { ...baseNc, facturapi_claim_at: reciente },
    claimTag: "PENDING:nc-1", edadMin: 4, user: ncUser, falloRemotoConfirmado: true,
  });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).outcome, "liberado");
  assertEquals(getLtCalls(), 0);
  assertEquals([state.facturapi_id, state.facturapi_claim_at, state.facturapi_pendiente_id, state.facturapi_pendiente_at], [null, null, null, null]);
  assertEquals((bitacora[0]?.detalles as Record<string, unknown>)?.fallo_remoto_confirmado, true);
});

Deno.test("buscarCfdiPorExternalId: usa consulta indexada O(1) y clasifica todos los estados", async () => {
  const UUID = "5f9c1c2a-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
  const llamados: unknown[] = [];
  const clientWith = (res: Record<string, unknown>) => ({
    invoices: { list: (params: unknown) => { llamados.push(params); return Promise.resolve(res); } },
  });
  const cases: Array<[Record<string, unknown>, string, string]> = [
    [{ data: [{ id: "i1", uuid: UUID, status: "valid", external_id: "PENDING:t1" }], total_pages: 1 }, "PENDING:t1", "encontrado"],
    [{ data: [{ id: "i2", status: "failed", external_id: "PENDING:t2" }], total_pages: 1 }, "PENDING:t2", "fallido_remoto"],
    [{ data: [{ id: "i3", status: "pending", external_id: "PENDING:t3" }], total_pages: 1 }, "PENDING:t3", "pendiente_remoto"],
    [{ data: [], total_pages: 1 }, "PENDING:t4", "no_encontrado"],
    [{ data: [], total_pages: 2 }, "PENDING:t5", "incierto"],
    [{ data: Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, external_id: "OTRO" })) }, "PENDING:t6", "incierto"],
  ];
  for (const [res, tag, esperado] of cases) {
    assertEquals(((await buscarCfdiPorExternalId(clientWith(res), tag, null)) as { kind: string }).kind, esperado);
  }
  assertEquals(llamados[0], { external_id: "PENDING:t1", limit: 10 });
});

Deno.test("liberarClaim y liberarClaimPago: pasan 0 con fallo remoto confirmado y 60 en no_encontrado", async () => {
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const bitacora: Array<Record<string, unknown>> = [];
  const supabase = {
    rpc: (fn: string, args: Record<string, unknown>) => { rpcCalls.push({ fn, args }); return Promise.resolve({ data: true, error: null }); },
    from: () => ({ insert: (payload: Record<string, unknown>) => { bitacora.push(payload); return Promise.resolve({ error: null }); } }),
  } as unknown as SupabaseClient;
  const pago: PagoRow = {
    id: "pago-1", organization_id: baseFactura.organization_id, facturapi_rep_id: "PENDING:p1",
    facturapi_rep_claim_at: new Date(Date.now() - 5 * 60_000).toISOString(), factura_id: baseFactura.id,
  };
  await liberarClaim({ supabase, factura: baseFactura, claimTag: "PENDING:f1", edadMin: 5, user: ncUser });
  await liberarClaim({ supabase, factura: baseFactura, claimTag: "PENDING:f1", edadMin: 5, user: ncUser, falloRemotoConfirmado: true });
  await liberarClaimPago({ supabase, pago, claimTag: "PENDING:p1", edadMin: 5, user: ncUser });
  await liberarClaimPago({ supabase, pago, claimTag: "PENDING:p1", edadMin: 5, user: ncUser, falloRemotoConfirmado: true });
  assertEquals(rpcCalls[0], { fn: "liberar_claim_facturapi_huerfano", args: { p_factura_id: baseFactura.id, p_min_edad_minutos: MIN_EDAD_LIBERACION_MINUTOS } });
  assertEquals(rpcCalls[1], { fn: "liberar_claim_facturapi_huerfano", args: { p_factura_id: baseFactura.id, p_min_edad_minutos: 0 } });
  assertEquals(rpcCalls[2], { fn: "liberar_claim_rep_huerfano", args: { p_pago_id: pago.id, p_min_edad_minutos: MIN_EDAD_LIBERACION_MINUTOS } });
  assertEquals(rpcCalls[3], { fn: "liberar_claim_rep_huerfano", args: { p_pago_id: pago.id, p_min_edad_minutos: 0 } });
  assertEquals((bitacora[1]?.detalles as Record<string, unknown>)?.fallo_remoto_confirmado, true);
  assertEquals((bitacora[3]?.detalles as Record<string, unknown>)?.fallo_remoto_confirmado, true);
});
