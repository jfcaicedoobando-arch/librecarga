import { numeroVinculos } from "../domain/acuseMcp";
import {
  acuseConsolidacionValido, coincideConsolidacion, consolidacionMcp, datosAcuseConsolidacion, type confirmarConsolidacion,
} from "../domain/consolidacionMcp";
import { datosLote } from "./revisionLote";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { toDbJson } from "@/lib/supabase/cast";

// La lectura envía dos nulos explícitos. La intersección con la firma generada
// de mcp_permiso_rep volvería a exigir valores antes de elegir una conexión.
type Contract = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Database["public"]["Functions"], "mcp_permiso_rep"> & {
      mcp_erp: { Args: { p_org: string; p_accion: string; p_datos: Json }; Returns: Json };
      mcp_permiso_rep: { Args: { p_org: string; p_acceso: string | null; p_habilitado: boolean | null }; Returns: Json };
    };
  };
};
const cliente = z.custom<SupabaseClient<Contract>>(valor => valor === supabase && typeof supabase.rpc === "function");
const id = z.uuid();
const accion = z.enum(["aclarar", "vincular", "cobro", "pago", "vinculos", "clasificar", "vinculos_individuales"]);
const acceso = z.object({
  id, preparar: z.boolean(), modular: z.boolean().optional(), vence: z.string(), nombre: z.string(), creado: z.string(),
  ultimo_uso: z.string().nullable(), renovacion_de: id.nullable(), modo: z.enum(["clave", "oauth"]).default("clave"), revocado: z.string().nullable(),
  estado: z.enum(["pendiente", "conectada", "por_vencer", "expirada", "revocada"]),
  pendientes: z.number().int().nonnegative(),
});
const conexiones = z.object({ empresa: z.string(), rfc: z.string(), accesos: z.array(acceso) });
const credencial = z.object({ id, token: z.string().regex(/^lc_mcp_[a-f0-9]{64}$/), vence: z.string() });
const bandeja = z.object({
  solicitudes: z.array(z.object({
    id, accion: accion.or(z.enum(["corregir_lote", "pago_historico", "traspaso_historico",
      "factura_proveedor", "reasignar", "consolidacion_embarques"])),
    factura: id.nullish(), linea: id.nullish(), fecha: z.string(), estado: z.string(), creada: z.string(), cuenta: id, alias: z.string(),
  })),
});
const documentos = z.array(z.object({
  tipo: z.literal("pago").optional(), interno: z.string().nullish(), expediente: z.string().nullish(),
  proveedor: id.nullish(), nombreProveedor: z.string().nullish(),
  factura: id, pago: id, folio: z.string().nullish(), folioRep: z.union([z.number(), z.string()]).nullish(),
  estadoRep: z.string().nullish(), monto: z.number(),
})).optional();
const acuse = z.object({
  solicitud: id, fecha: z.string(), estado: z.enum(["registrada", "rechazada", "devuelta"]), motivo: z.string(),
  autor: id, responsable: id, version: z.string(), pago: id.nullish(), movimiento: id.nullish(),
  anterior: z.number().optional(), actual: z.number().optional(),
  revision: z.number().nullish(), vinculo: id.nullish(),
  vinculos: z.array(z.object({ id, linea: id, movimiento: id, importe: z.number(), documentos, documentosTruncados: z.boolean().optional() })).optional(),
});
const avisoMcp = {
  requiereAviso: z.boolean().optional(), avisoId: id.nullish(), versionAviso: z.number().int().positive().nullish(),
  estadoAviso: z.enum(["vigente", "faltante", "desactualizado", "no_requerido"]).optional(),
};
const partidaMcp = z.object({
  ...avisoMcp,
  linea: id, movimiento: id, fecha: z.string(), fechaMovimiento: z.string(), importe: z.number(),
  importeBanco: z.number(), remanenteBanco: z.number(), remanenteAuxiliar: z.number(),
  disponible: z.number().optional(), estadoConciliacion: z.string().optional(),
  tipoRegistro: z.string().optional(), elegible: z.boolean().optional(), motivoElegibilidad: z.string().optional(),
  referenciaBanco: z.string().nullish(), referenciaMovimiento: z.string().nullish(), conceptoMovimiento: z.string().nullish(),
  estadoReferencia: z.enum(["incompleta", "coincide"]).optional(),
  referenciaCoincide: z.boolean().nullish(), cliente: id.nullish(), documentosTruncados: z.boolean().optional(),
  documentos,
});
export type PartidaMcp = z.infer<typeof partidaMcp>;
const detalle = z.object({
  id, version: z.string(), vence: z.string(), creada: z.string(), autor: id,
  resumen: z.union([consolidacionMcp, datosLote.extend({ accion: z.literal("corregir_lote"), motivo: z.string() }), z.object({
    empresa: z.string(), accion, cuenta: id, banco: z.string(), ultimos: z.string(),
    fecha: z.string(), linea: id, referencia: z.string(), importe: z.number(), moneda: z.string(),
    destino: id.nullable(), documento: z.string().nullable(), tercero: z.string().nullable(),
    forma: z.string().nullable(), metodo: z.string().nullable(), tipoCambio: z.number().nullable(),
    saldo: z.number(), saldoFinal: z.number(), cartera: z.number().nullable(), carteraFinal: z.number().nullable(),
    motivo: z.string(), naturaleza: z.string(), soporte: z.string(),
    naturalezaPropuesta: z.string().optional(), soportePropuesto: z.string().optional(), remanenteBanco: z.number().optional(),
    modo: z.enum(["exactos", "remesa", "individuales"]).optional(), remanenteRemesa: z.number().nullish(),
    statementId: id.nullish(), versionDocumento: z.union([z.number().int().positive(), z.string()]).nullish(),
    ...avisoMcp,
    partidas: z.array(partidaMcp).optional(),
  })]),
  acuse: acuse.extend(datosAcuseConsolidacion.shape).or(acuse).nullable(),
  puente: z.object({ estado: z.string(), pausa: z.boolean(), entrega: z.string().nullable(), poliza: z.string().nullable() }),
});
export type DetalleMcp = z.infer<typeof detalle>;
export type AccesoMcp = z.infer<typeof acceso>;
export type SesionAccesoMcp = { org: string; persona: string };
export type SesionMcp = SesionAccesoMcp & { cuenta: string };
export type DecisionMcp = { id: string; version: string; motivo: string; accion: "aprobar" | "rechazar" | "devolver";
  revisionConfirmada?: true; paresConfirmados?: { linea: string; movimiento: string }[];
  consolidacionConfirmada?: ReturnType<typeof confirmarConsolidacion>;
};

export class ErrorMcp extends Error {}

function errorSeguro(codigo: string) {
  if (codigo === "MCP_AVISO" || codigo === "LC_BANCO_AVISO") return "Completa el expediente del depósito y prepara una nueva propuesta con el aviso vigente.";
  if (codigo === "MCP_IGNORADO" || codigo === "LC_BANCO_IGNORADO") return "Apunte ignorado. Revisa el motivo en el auxiliar antes de continuar.";
  if (codigo === "MCP_VENCIDA") return "La propuesta venció. Prepara otra y vuelve a revisar los importes.";
  if (codigo === "MCP_ACCESO") return "Verifica la empresa activa, tus permisos y la vigencia del acceso.";
  if (codigo === "MCP_MAXIMO") return "Ya tienes cinco accesos activos. Revoca uno antes de crear otro.";
  if (codigo === "MCP_RENOVACION") return "Actualiza los accesos y comprueba que la clave nueva se haya conectado antes de completar la renovación.";
  if (codigo === "MCP_PERIODO") return "El periodo está cerrado o la fecha es futura.";
  if (codigo === "MCP_EXISTENTE") return "Hay otro registro posible. Revisa si basta con vincularlo.";
  if (codigo.startsWith("MCP_") || codigo.startsWith("LC_")) {
    return "La operación ya no coincide con la propuesta. Revisa saldos, factura, periodo y vínculos antes de preparar otra.";
  }
  return "No se pudo confirmar el resultado. Actualiza para recuperar el acuse antes de volver a intentarlo.";
}

async function rpc({ org, cuenta }: SesionAccesoMcp & { cuenta?: string }, accion: string, args: object = {}) {
  const { data, error } = await cliente.parse(supabase).rpc("mcp_erp", {
    p_org: org, p_accion: accion, p_datos: toDbJson(cuenta ? { cuenta, ...args } : args),
  });
  if (error) throw new ErrorMcp(errorSeguro(error.message));
  return data;
}

export async function leerBandeja(s: SesionMcp) {
  return bandeja.parse(await rpc(s, "bandeja"));
}
function acuseIncompleto({ resumen, acuse }: DetalleMcp) {
  if (acuse?.estado !== "registrada") return false;
  if (resumen.accion === "consolidacion_embarques") return !acuseConsolidacionValido(resumen, acuse);
  if (resumen.accion === "clasificar") return !acuse.revision;
  return resumen.accion === "vinculos_individuales" && !numeroVinculos({ resumen, acuse });
}

function comprobar(s: SesionMcp, solicitud: string, respuesta: unknown, version?: string) {
  const propuesta = detalle.parse(respuesta);
  if (propuesta.id !== solicitud || propuesta.autor !== s.persona || propuesta.resumen.cuenta !== s.cuenta) {
    throw new Error("La solicitud no corresponde a esta sesión.");
  }
  const a = propuesta.acuse;
  if ((version && propuesta.version !== version) || (a && (a.solicitud !== solicitud ||
      a.autor !== s.persona || a.responsable !== s.persona || a.version !== propuesta.version))) {
    throw new Error("Actualiza la propuesta para comprobar el acuse.");
  }
  if (acuseIncompleto(propuesta)) {
    throw new Error("Actualiza la propuesta para comprobar el acuse.");
  }
  return propuesta;
}
export async function leerPropuesta(s: SesionMcp, solicitud: string) {
  return comprobar(s, solicitud, await rpc(s, "detalle", { id: id.parse(solicitud) }));
}
export async function decidirPropuesta(s: SesionMcp, decision: DecisionMcp) {
  const { accion, ...args } = decision;
  const confirmada = comprobar(s, args.id, await rpc(s, accion, args), args.version);
  if (!confirmada.acuse || (decision.consolidacionConfirmada &&
      (confirmada.resumen.accion !== "consolidacion_embarques" || confirmada.acuse.estado !== "registrada" ||
       !coincideConsolidacion(confirmada.resumen, decision.consolidacionConfirmada)))) {
    throw new Error("Actualiza la propuesta para comprobar el acuse.");
  }
  return confirmada;
}
export async function leerConexiones(s: SesionAccesoMcp) {
  return conexiones.parse(await rpc(s, "conexiones"));
}

export async function permisosRepMcp(s: SesionAccesoMcp, cambio?: { acceso: string; habilitado: boolean }) {
  const { data, error } = await cliente.parse(supabase).rpc("mcp_permiso_rep", {
    p_org: s.org, p_acceso: cambio ? id.parse(cambio.acceso) : null, p_habilitado: cambio?.habilitado ?? null,
  });
  if (error) throw new ErrorMcp(errorSeguro(error.message));
  const { accesos } = z.object({ accesos: z.array(id) }).parse(data);
  if (cambio && accesos.includes(cambio.acceso) !== cambio.habilitado) {
    throw new ErrorMcp("No se pudo verificar el permiso de sustitución de REP.");
  }
  return accesos;
}

export async function crearAcceso(s: SesionAccesoMcp, nombre: string, preparar: boolean) {
  return credencial.parse(await rpc(s, "crear", { nombre, preparar }));
}

export async function renovarAcceso(s: SesionAccesoMcp, acceso: string) {
  return credencial.parse(await rpc(s, "renovar", { id: acceso }));
}

export async function completarRenovacion(s: SesionAccesoMcp, acceso: string) {
  z.object({ ok: z.literal(true) }).parse(await rpc(s, "completar_renovacion", { id: acceso }));
}

export async function revocarAcceso(s: SesionAccesoMcp, acceso: string) {
  z.object({ ok: z.literal(true) }).parse(await rpc(s, "revocar", { id: acceso }));
}

const permisoLectura = z.object({ lecturas: z.array(z.string()), revisionLecturas: id.nullable() });
const opcionesLectura = permisoLectura.extend({
  id, nombre: z.string(), rol: z.string(), modo: z.enum(["clave", "oauth"]), vence: z.string(),
  disponibles: z.array(z.string()),
});
export type OpcionesLectura = z.infer<typeof opcionesLectura>;

export async function consultarLectores(s: SesionAccesoMcp) {
  const respuesta = await rpc(s, "lectores_autorizables");
  return z.object({ accesos: z.array(opcionesLectura) }).parse(respuesta).accesos;
}

export async function cambiarLecturas(s: SesionAccesoMcp, actual: OpcionesLectura, lecturas: string[]) {
  if (lecturas.some(nombre => !actual.disponibles.includes(nombre))) throw new Error("Consulta no disponible.");
  const respuesta = await rpc(s, "configurar_lecturas", { id: actual.id, revision: actual.revisionLecturas, lecturas });
  const permisos = permisoLectura.parse(respuesta);
  if (!permisos.revisionLecturas || permisos.lecturas.length !== lecturas.length ||
      !lecturas.every(nombre => permisos.lecturas.includes(nombre))) throw new Error("Permisos sin confirmar.");
  return { ...actual, ...permisos };
}
