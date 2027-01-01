import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { authorizeOrgRole, ROLES_COBRANZA_FISCAL } from "../_shared/auth.ts";
import { getFacturapiClient } from "../_shared/facturapiClient.ts";
import { sustituirRep } from "../_shared/sustitucionRep/sustitucion.ts";
import { ejecutarAgrupado } from "../_shared/repAgrupado/motor.ts";
import { archivosRep } from "./repBoveda.ts";
import type { CanalRep } from "./repAcciones.ts";

// No se crea una identidad a partir de argumentos del cliente. El acceso, su titular,
// la propuesta y el ambiente vienen del servidor y se validan de nuevo al reservar.
export function canalFiscal(db: SupabaseClient, perfil?: string): CanalRep {
  return {
    archivos: archivosRep(db),
    agrupado: {
      async contexto(digest) {
        const { data, error } = await db.rpc("rep_agrupado_mcp", { p_huella: digest || null, p_perfil: perfil ?? null });
        return error ? null : data;
      },
      ejecutar: (actor, datos) => ejecutarAgrupado(db, actor, datos),
    },
    async contexto(digest, solicitud, buscar) {
      const { data, error } = await db.rpc("mcp_rep_contexto", {
        p_huella: digest || null, p_perfil: perfil ?? null, p_solicitud: solicitud ?? null,
        p_cuenta: buscar?.cuenta ?? null, p_original: buscar?.original ?? null,
      });
      return error ? null : data;
    },
    async ejecutar({ paso, solicitud, contexto: c, sustituto }) {
      if (!await authorizeOrgRole(db, c.actor, c.org, ROLES_COBRANZA_FISCAL)) return { error: "MCP_REP_PERMISO" };
      const sdk = await getFacturapiClient(db, c.org, c.ambiente);
      if (!sdk.ok || sdk.data.ambiente !== c.ambiente) return { error: "MCP_REP_ORIGEN" };
      const respuesta = await sustituirRep({
        db, sdk: sdk.data, actor: c.actor, org: c.org, id: c.pago, viaMcp: true,
        json: (body, status = 200) => Response.json(body, { status }),
        s: { sustitucion: paso, propuestaMcp: solicitud, original: c.original.toUpperCase(),
          revision: c.revision, sustituto, confirmar: paso !== "consultar" },
      });
      const resultado = await respuesta.json();
      if (!respuesta.ok) {
        if (resultado.error === "MCP_REP_VIGENCIA") return { error: "MCP_REP_VIGENCIA" };
        if (resultado.error === "MCP_REP_VERSION") return { error: "MCP_REP_VERSION" };
        return { error: "MCP_REP_SEGUIMIENTO" };
      }
      const { vigenciaSat, pendiente, fecha, recibido, moneda, fiscal } = resultado;
      const comparacion = { fecha, recibido, moneda, tipoCambio: fiscal?.tipoCambio, fuente: fiscal?.fuente,
        totalMxn: fiscal?.totalMxn, iva: fiscal?.iva, ivaMxn: fiscal?.ivaMxn };
      return { vigenciaSat, pendiente, comparacion, cancelacionPorSustitucion: resultado.cancelacionPorSustitucion === true };
    },
  };
}
