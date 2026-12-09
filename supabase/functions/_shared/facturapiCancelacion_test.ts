// @ts-nocheck — Deno runtime.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  ESTADOS_CANCELACION_RECONCILIABLES,
  MOTIVOS_CANCELACION_SAT,
  confirmarMarcaTimeoutCancelacion,
  manejarFalloCancelacionFacturapi,
  respuestaCancelacionPendiente,
  respuestaCancelacionRechazada,
  respuestaEstadoCancelacionDesconocido,
} from "./facturapiCancelacion.ts";

function fakeSupabase(estadoActual = "none") {
  const bitacoraRows: unknown[] = [];
  const supabase = {
    from(tabla: string) {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () => Promise.resolve({ data: { cancellation_status: estadoActual }, error: null }),
        insert: (row: unknown) => {
          if (tabla === "bitacora_actividad") bitacoraRows.push(row);
          return Promise.resolve({ data: null, error: null });
        },
      };
      return chain;
    },
  } as unknown as Parameters<typeof confirmarMarcaTimeoutCancelacion>[0]["supabase"];
  return { supabase, bitacoraRows };
}

Deno.test("MOTIVOS_CANCELACION_SAT y ESTADOS_CANCELACION_RECONCILIABLES exponen contratos SAT", () => {
  assertEquals([...MOTIVOS_CANCELACION_SAT].sort(), ["01", "02", "03", "04"]);
  assertEquals(ESTADOS_CANCELACION_RECONCILIABLES, ["pending", "verifying"]);
});

Deno.test("confirmarMarcaTimeoutCancelacion detecta estado ya reconciliable y registra bitácora", async () => {
  const { supabase, bitacoraRows } = fakeSupabase("pending");
  const res = await confirmarMarcaTimeoutCancelacion({
    supabase,
    tabla: "facturas",
    columnaEstado: "cancellation_status",
    entidadId: "fac-1",
    organizationId: "org-1",
    usuarioId: "usr-1",
    accionBitacora: "facturapi_cancelar_timeout",
    actualizadas: [],
    motivo: "02",
    op: "invoices.cancel",
    timeoutMs: 22_000,
  });
  assertEquals(res, { persisted: true, cancellationStatus: "pending" });
  assertEquals(bitacoraRows.length, 1);
});

Deno.test("manejarFalloCancelacionFacturapi responde 202 cuando el fallo es incierto y queda persistido", async () => {
  const { supabase, bitacoraRows } = fakeSupabase("verifying");
  const res = await manejarFalloCancelacionFacturapi({
    err: { response: { status: 503, data: { message: "Service Unavailable" } } },
    supabase,
    organizationId: "org-1",
    usuarioId: "usr-1",
    entidadId: "fac-1",
    accionBitacora: "facturapi_cancelar_failed",
    marcarIncierto: () => Promise.resolve({ persisted: true, cancellationStatus: "verifying" }),
    mensajeIncierto: "Verificando estado...",
  });
  assertEquals(res.status, 202);
  const body = await res.json();
  assertEquals(body.uncertain, true);
  assertEquals(body.cancellation_status, "verifying");
  assertEquals(bitacoraRows.length, 0);
});

Deno.test("manejarFalloCancelacionFacturapi registra bitácora y responde 502 en rechazo definitivo", async () => {
  const { supabase, bitacoraRows } = fakeSupabase();
  const res = await manejarFalloCancelacionFacturapi({
    err: { response: { status: 422, data: { message: "No cancelable" } } },
    supabase,
    organizationId: "org-1",
    usuarioId: "usr-1",
    entidadId: "fac-1",
    accionBitacora: "facturapi_cancelar_failed",
    marcarIncierto: () => Promise.resolve({ persisted: false, cancellationStatus: "none" }),
    mensajeIncierto: "Verificando estado...",
  });
  assertEquals(res.status, 502);
  const body = await res.json();
  assertEquals(body.error, "facturapi_error");
  assertEquals(body.status, 422);
  assertEquals(body.message, "No cancelable");
  assertEquals(bitacoraRows.length, 1);
});

Deno.test("respuestas terminales compartidas devuelven status y payload esperados", async () => {
  const exp = respuestaCancelacionRechazada("expired", "Rechazada");
  assertEquals(exp.status, 409);
  assert((await exp.json()).message.includes("72 h"));

  const pend = respuestaCancelacionPendiente({ cancellationStatus: "pending", message: "En espera" });
  assertEquals(pend.status, 200);
  assertEquals((await pend.json()).pending, true);

  const desc = respuestaEstadoCancelacionDesconocido("weird", "");
  assertEquals(desc.status, 502);
  assert((await desc.json()).message.includes("weird"));
});
