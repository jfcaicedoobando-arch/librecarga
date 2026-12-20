/**
 * Lectura/escritura de las tablas `configuracion` (organización-scope) y
 * `configuracion_global` (sistema). Las claves guardan JSON arbitrario.
 */
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { CONFIG_IVA_FRONTERA } from "@/lib/financial/ivaFrontera";
import { fromDb } from "@/lib/supabase/cast";
import { unwrap } from "@/lib/supabase/response";
import { registrarActividad } from "@/services/bitacora/registrar";
import type { ConfigGlobalItem, ConfigItem, ConfigTable } from "./configuracionTypes";
import { invalidarEmisorCache } from "./emisor";

// ── Configuración por organización (usada por panel de admin de ORG) ───────
export async function fetchConfiguracionByOrg(orgId: string): Promise<ConfigItem[]> {
  if (!orgId) {
    throw new Error("fetchConfiguracionByOrg requiere organizationId.");
  }
  const data = await unwrap(supabase.rpc("fn_admin_org_config", { p_org: orgId }));
  return fromDb<ConfigItem[]>(data ?? []);
}

// ── Configuración de la organización activa (hook useConfiguracion) ─────────
export async function fetchConfiguracion(orgId: string): Promise<ConfigItem[]> {
  // Ola 4 · N11 (fail-closed): `configuracion` es org-scope; sin filtro, el
  // .find() de getVal leía la fila de CUALQUIER tenant que la RLS devolviera
  // primero (super_admin).
  if (!orgId) {
    throw new Error("fetchConfiguracion requiere organizationId (fail-closed N11).");
  }
  const data = await unwrap(
    supabase
      .from("configuracion")
      .select("*")
      .eq("organization_id", orgId)
      .order("categoria")
      .order("clave"),
  );
  return fromDb<ConfigItem[]>(data ?? []);
}

/**
 * Helper privado: aplica una lista de updates `{ valor }` sobre cualquiera de
 * las dos tablas de configuración. Encapsula el `Promise.all` y la
 * propagación del primer error.
 */
async function updateConfigItems(
  table: ConfigTable,
  items: { categoria: string; clave: string; valor: unknown }[],
  orgId?: string,
): Promise<void> {
  // Ola 4 · N11: el UPDATE por (categoria, clave) sin organization_id pisaba
  // la clave en TODAS las organizaciones cuando guardaba un super_admin (la
  // RLS "Tenant admin configuracion" le permite escribir en cualquier tenant).
  // `configuracion_global` SÍ es global: no lleva filtro a propósito.
  if (table === "configuracion" && !orgId) {
    throw new Error("updateConfigItems(configuracion) requiere organizationId (fail-closed N11).");
  }
  const results = await Promise.all(
    items.map((item) => {
      if (table === "configuracion") {
        // Ronda YAGNI · defecto 5: en organizaciones nuevas la fila de la clave
        // no existe, así que el UPDATE afectaba 0 filas y la UI decía "guardado"
        // sin persistir nada. Con upsert se crea la fila del tenant, y el
        // `select` permite detectar el caso de 0 filas afectadas.
        return supabase
          .from("configuracion")
          .upsert(
            {
              organization_id: orgId as string,
              categoria: item.categoria,
              clave: item.clave,
              valor: item.valor as TablesUpdate<"configuracion">["valor"],
            },
            { onConflict: "organization_id,categoria,clave" },
          )
          .select("id");
      }
      return supabase
        .from("configuracion_global")
        .update({ valor: item.valor as TablesUpdate<"configuracion_global">["valor"] })
        .eq("categoria", item.categoria)
        .eq("clave", item.clave)
        .select("id");
    }),
  );

  // También invalida ante escrituras parciales: alguna clave pudo guardarse
  // aunque otra falle. La siguiente exportación debe volver a leerla.
  if (table === "configuracion" && items.some((item) => item.categoria === "empresa")) invalidarEmisorCache();
  const firstError = results.find((r) => r.error);
  if (firstError?.error) throw firstError.error;
  // Fail-closed: si la RLS o una clave inexistente dejan 0 filas escritas, no
  // reportamos éxito.
  const vacio = results.findIndex((r) => (r.data ?? []).length === 0);
  if (vacio >= 0) {
    const it = items[vacio];
    throw new Error(
      `No se pudo guardar la configuración "${it.categoria}.${it.clave}": no se escribió ningún registro (revisa tus permisos).`,
    );
  }
  await registrarActividad({
    modulo: "configuracion",
    accion: table === "configuracion_global" ? "editar_configuracion_global" : "editar_configuracion",
    detalles: { claves: items.map((i) => `${i.categoria}.${i.clave}`) },
  });
}

export async function updateConfiguracionByCategoriaClave(
  orgId: string,
  items: { categoria: string; clave: string; valor: unknown }[],
): Promise<void> {
  const alerta = items.find(i => i.categoria === "operaciones" && i.clave === "reconciliacion_varianza_alerta_pct");
  const critica = items.find(i => i.categoria === "operaciones" && i.clave === "reconciliacion_varianza_critica_pct");
  if (alerta || critica) {
    if (items.length !== 2 || typeof alerta?.valor !== "number" || typeof critica?.valor !== "number") {
      throw new Error("Guarda juntos el umbral de alerta y el crítico.");
    }
    const { error } = await supabase.rpc("guardar_umbrales_reconciliacion", {
      p_org: orgId, p_alerta: alerta.valor, p_critica: critica.valor,
    });
    if (error) throw error;
    return;
  }
  const ivaFrontera = items.find(
    (i) => i.categoria === CONFIG_IVA_FRONTERA.categoria && i.clave === CONFIG_IVA_FRONTERA.clave,
  );
  if (ivaFrontera) {
    if (items.length !== 1 || typeof ivaFrontera.valor !== "boolean") {
      throw new Error("El ajuste de IVA 8% fronterizo debe guardarse de forma individual como booleano.");
    }
    const { error } = await supabase.rpc("set_iva_frontera_habilitada", {
      p_org: orgId,
      p_habilitada: ivaFrontera.valor,
    });
    if (error) throw error;
    return;
  }
  return updateConfigItems("configuracion", items, orgId);
}

export async function fetchConfiguracionGlobal(): Promise<ConfigGlobalItem[]> {
  const data = await unwrap(
    supabase
      .from("configuracion_global")
      .select("*")
      .order("categoria")
      .order("clave"),
  );
  return fromDb<ConfigGlobalItem[]>(data ?? []);
}

export async function updateConfiguracionGlobalItems(
  items: { categoria: string; clave: string; valor: unknown }[],
): Promise<void> {
  return updateConfigItems("configuracion_global", items);
}

// ── Cierre de periodo contable (RPC dedicada, con motivo + bitácora) ───────
export async function actualizarCierrePeriodo(
  orgId: string,
  fecha: string | null,
  motivo?: string,
): Promise<void> {
  const { supabase } = await import("@/integrations/supabase/client");
  const { run } = await import("@/lib/supabase/response");
  await run(
    supabase.rpc("actualizar_cierre_periodo", {
      p_org: orgId,
      // SAFE-CAST: `p_fecha: null` reabre el periodo en SQL; PostgREST tipa el arg como string.
      p_fecha: fecha as string,
      p_motivo: motivo,
    }),
  );
}
