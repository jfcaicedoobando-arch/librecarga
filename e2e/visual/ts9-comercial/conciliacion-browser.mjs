import { createClient } from "@supabase/supabase-js";
import { obtenerReconciliacion3Columnas } from "@/features/embarques/services/reconciliacion3Columnas";
import { olvidarEmbarqueInterno } from "@/features/embarques/services/internoEmbarque";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";

export let supabase;
export async function medir(actor, id, anon, cap) {
  const { token, role, userId, organizationId } = actor;
  setAuthSnapshot({ userId, organizationId, role, effectiveRole: role });
  olvidarEmbarqueInterno();
  const requests = {};
  let bytes = 0;
  supabase = createClient(location.origin, anon, {
    auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
    accessToken: async () => token,
    global: {
      async fetch(url, init) {
        const path = new URL(url).pathname.split("/").at(-1);
        requests[path] = (requests[path] ?? 0) + 1;
        if (cap && path === "obtener_costos_cotizacion_version") {
          const target = new URL(url);
          target.searchParams.set("limit", String(cap));
          url = target.href;
        }
        const response = await fetch(url, init);
        const payload = await response.arrayBuffer();
        bytes += payload.byteLength;
        return new Response(payload, response);
      },
    },
  });
  let result = null;
  let error = null;
  const start = performance.now();
  try {
    result = await obtenerReconciliacion3Columnas(id);
  } catch (e) {
    error = e.message;
  }
  return { result, error, requests, bytes, elapsed: Math.round((performance.now()-start)*10)/10 };
}
