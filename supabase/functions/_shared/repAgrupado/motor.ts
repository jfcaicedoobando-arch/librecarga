import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../auth.ts";
import { consultarVigenciaCfdi } from "../vigenciaRep.ts";
import { type Actor, ErrorAgrupado, expediente, exigir, leerSolicitud } from "./contrato.ts";
import { procesarAgrupado, type Servicios } from "./flujo.ts";
import { proveedor } from "./proveedor.ts";

export { ErrorAgrupado };

async function leerArchivos(db: SupabaseClient, org: string, ids: string[]) {
  exigir(ids.length === new Set(ids).size, "DATOS");
  const { data, error } = await db.from("cliente_documentos").select("id,cliente_id,nombre,archivo,tamano_bytes")
    .eq("organization_id", org).is("deleted_at", null).in("id", ids);
  exigir(!error && data?.length === ids.length);
  const cliente = data[0].cliente_id;
  const xmls: string[] = [];
  let total = 0;
  for (const d of data) {
    exigir(d.cliente_id === cliente && /\.xml$/i.test(d.nombre) && d.archivo.startsWith("clientes/" + cliente + "/")
      && !/[\\%?#]|\.\./.test(d.archivo) && d.tamano_bytes > 0 && d.tamano_bytes <= 262144);
    total += Number(d.tamano_bytes);
    exigir(total <= 1048576);
    const archivo = await db.storage.from("documentos").download(d.archivo, {}, { signal: AbortSignal.timeout(10000) });
    exigir(!archivo.error && archivo.data?.size === d.tamano_bytes);
    xmls.push(new TextDecoder("utf-8", { fatal: true }).decode(await archivo.data.arrayBuffer()));
  }
  return { cliente, xmls };
}

function errorBase(mensaje: string) {
  if (mensaje.includes("REP_AGRUPADO_ACCESO")) return "PERMISO";
  if (/REP_AGRUPADO_(DUPLICADO|ANTECEDENTE)/.test(mensaje)) return "DUPLICADO";
  if (mensaje.includes("REP_AGRUPADO_CLIENTE")) return "CLIENTE";
  if (/REP_AGRUPADO_(NOTA|XML|DOCUMENTOS)/.test(mensaje)) return "DOCUMENTOS";
  return "CAMBIO";
}

export function servicios(db: SupabaseClient, a: Actor, movimiento: string): Servicios {
  return {
    async guardar(paso, datos = {}) {
      const { data, error } = await db.rpc("rep_agrupado", {
        p_org: a.org, p_actor: a.actor, p_acceso: a.acceso, p_movimiento: movimiento, p_paso: paso, p_datos: datos,
      });
      if (error) throw new ErrorAgrupado(errorBase(error.message));
      return expediente.parse(data);
    },
    archivos: ids => leerArchivos(db, a.org, ids),
    async cliente(perfil) {
      const { data: c, error } = await db.from("clientes").select("id,nombre,rfc,regimen_fiscal,codigo_postal")
        .eq("organization_id", a.org).eq("rfc", perfil.rfc).is("deleted_at", null).single();
      exigir(!error && c && c.rfc === perfil.rfc && c.nombre?.trim() === perfil.nombre &&
        c.regimen_fiscal === perfil.regimen && c.codigo_postal === perfil.cp, "CLIENTE");
      return { id: c.id, ...perfil };
    },
    proveedor: emisor => proveedor(db, a.org, emisor),
    async vigente(c) {
      const sat = await consultarVigenciaCfdi({ ...c, ambiente: "live" });
      exigir(sat.estado === "Vigente" && sat.estatusCancelacion === null && sat.consultadoEl, "VIGENCIA");
      return sat.consultadoEl;
    },
  };
}

export async function ejecutarAgrupado(db: SupabaseClient, actor: Actor, datos: unknown): Promise<Record<string, unknown>> {
  const s = leerSolicitud(datos);
  exigir(await authorizeOrgRole(db, actor.actor, actor.org, ROLES_EMISOR_FISCAL), "PERMISO");
  try {
    return await procesarAgrupado(servicios(db, actor, s.movimiento), s);
  } catch (e) {
    if (e instanceof ErrorAgrupado) throw e;
    // Los errores nativos del parser, PostgREST y del PAC pueden contener XML o datos fiscales.
    throw new ErrorAgrupado(s.paso === "previsualizar" ? "PROVEEDOR" : "PENDIENTE");
  }
}
