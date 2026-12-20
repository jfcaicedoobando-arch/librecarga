// CxC recordatorios (Sprint 1 — stub).
//
// Devuelve facturas por organización con saldo > 0 segmentadas por ventana
// de cobranza (-3d antes del vencimiento, +7d y +15d después). El envío real
// (correo / WhatsApp) se implementará en un sprint posterior cuando se
// integre Resend / WhatsApp Business.
//
// 12.51.14 — endurecido: requiere JWT y rol admin/operador. Para no-globalAdmin,
// la consulta se fuerza a la organización del caller para evitar fugas
// cross-tenant.
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { authenticate, checkAdminAccess } from "../_shared/auth.ts";
import { wrapEdgeHandler, captureEdgeException } from "../_shared/sentry.ts";

import {
  ventana,
  buildBucketEntry,
  calcularSaldoFactura,
  diasParaVencer,
} from "./helpers.ts";

interface Body { organization_id?: string }







async function authorize(
  req: Request,
  cors: Record<string, string>,
  targetOrgId?: string,
) {
  try {
    const auth = await authenticate(req);
    const { isGlobalAdmin, orgId: callerOrgId } = await checkAdminAccess(
      auth.adminClient,
      auth.userId,
      targetOrgId,
    );
    if (!isGlobalAdmin && !callerOrgId) {
      return {
        ok: false as const,
        error: new Response(
          JSON.stringify({ ok: false, error: "Permisos insuficientes" }),
          { status: 403, headers: { ...cors, "Content-Type": "application/json" } },
        ),
      };
    }
    return { ok: true as const, auth, isGlobalAdmin, callerOrgId };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.startsWith("503:")) {
      return {
        ok: false as const,
        error: new Response(
          JSON.stringify({ ok: false, error: "auth_unavailable", message: msg.slice(4) }),
          { status: 503, headers: { ...cors, "Content-Type": "application/json" } },
        ),
      };
    }
    if (msg.startsWith("401:")) {
      return {
        ok: false as const,
        error: new Response(
          JSON.stringify({ ok: false, error: "No autorizado" }),
          { status: 401, headers: { ...cors, "Content-Type": "application/json" } },
        ),
      };
    }
    throw e;
  }
}

Deno.serve(wrapEdgeHandler("cxc-recordatorios", async (req) => {
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = buildCors(req);

  try {
    const body = (await req.json().catch(() => ({}))) as Body;
    const authResult = await authorize(req, cors, body.organization_id);
    if (!authResult.ok) return authResult.error;
    const { auth, isGlobalAdmin, callerOrgId } = authResult;

    let effectiveOrgId = isGlobalAdmin ? body.organization_id : callerOrgId;
    if (isGlobalAdmin && !effectiveOrgId) {
      const { data: activa } = await auth.adminClient
        .from("super_admin_org_activa")
        .select("organization_id")
        .eq("user_id", auth.userId)
        .maybeSingle();
      effectiveOrgId = (activa as { organization_id?: string } | null)?.organization_id ?? undefined;
    }
    if (!effectiveOrgId) {
      return new Response(
        JSON.stringify({ error: "Se requiere organization_id o una organización activa seleccionada" }),
        { status: 400, headers: { ...cors, "Content-Type": "application/json" } },
      );
    }

    const query = auth.adminClient
      .from("facturas")
      .select(`
        id, numero, cliente_id, cliente_nombre, total, moneda, fecha_vencimiento,
        pagos_factura(monto_aplicado_factura, deleted_at),
        factura_notas_credito(monto, estado, deleted_at)
      `)
      .eq("organization_id", effectiveOrgId)
      .in("estado", ["Emitida", "Parcialmente pagada", "Vencida"])
      .is("deleted_at", null)
      .limit(5000);

    const { data, error } = await query;
    if (error) throw error;

    // FIX-12 · Anclar "hoy" a la fecha local de CDMX (no UTC): entre 18:00–23:59
    // CDMX el `setUTCHours(0)` avanzaba al día siguiente y una factura que vencía
    // ese mismo día aparecía como "vencida" antes de tiempo.
    const hoyMxIso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
    const [hy, hm, hd] = hoyMxIso.split("-").map(Number);
    const hoy = new Date(Date.UTC(hy, hm - 1, hd));

    const buckets: Record<string, Array<Record<string, unknown>>> = { "T-3": [], "T+7": [], "T+15": [] };

    for (const f of (data ?? [])) {
      const saldo = calcularSaldoFactura(f);
      if (saldo <= 0.01) continue;
      const dias = diasParaVencer(f.fecha_vencimiento, hoy);
      const v = ventana(dias);
      if (!v) continue;
      buckets[v].push(buildBucketEntry(f, saldo, dias));
    }

    return new Response(JSON.stringify({ ok: true, generado_en: new Date().toISOString(), buckets }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("cxc-recordatorios error", e instanceof Error ? e.message : String(e));
    await captureEdgeException(e, { fn: "cxc-recordatorios", status_code: 500 });
    return new Response(JSON.stringify({ ok: false, error: "Error interno del servidor" }), {
      headers: { ...cors, "Content-Type": "application/json" }, status: 500,
    });
  }
}));
