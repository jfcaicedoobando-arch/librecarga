import type { FacturapiInvoiceLike } from "../_shared/facturapiSdk.ts";
import type { DocumentoFacturapiIsr } from "../_shared/conciliarCfdiIsr.ts";
import type { ResultadoSolicitudTimbrado } from "../_shared/solicitarTimbradoIsr.ts";
import type { prepararSustitucion } from "../_shared/documentoSustituto.ts";
import { diferenciaRep, publicarVistaRep } from "../_shared/fuenteFiscalRep.ts";

export type Propuesta = ReturnType<typeof prepararSustitucion>;
export type Fase = "emitiendo" | "sin_timbre" | "emitido" | "cancelando" | "rechazada" | "finalizada";
export interface Intento {
  id: string; fase: Fase; revision: string;
  sustituto: string | null; proveedor_nuevo: string | null;
}
export interface Solicitud {
  propuestaMcp?: string;
  soporte?: unknown;
  sustitucion?: string; original?: string; sustituto?: string; revision?: string; confirmar?: boolean;
}

export interface Pasos {
  revision: string;
  propuesta: Propuesta;
  intento: Intento | null;
  reservar: () => Promise<Intento>;
  avanzar: (i: Intento, fase: Fase, campos?: Record<string, unknown>) => Promise<Intento>;
  original: () => Promise<FacturapiInvoiceLike>;
  crear: (payload: Propuesta["payload"], clave: string) => Promise<ResultadoSolicitudTimbrado>;
  recuperar: (clave: string) => Promise<DocumentoFacturapiIsr | null>;
  comprobar: (remoto: DocumentoFacturapiIsr, clave: string) => Promise<Record<string, unknown> | null>;
  vigente: (i: Intento) => Promise<boolean>;
  cancelar: (params: { motive: "01"; substitution: string }) => Promise<unknown>;
  acuse: () => Promise<string | null>;
}

function exigirVigente(doc: FacturapiInvoiceLike) {
  if (doc.status !== "valid" || doc.cancellation_status !== "none") throw new Error("rep_no_vigente");
}

async function emitir(p: Pasos) {
  exigirVigente(await p.original());
  const i = await p.reservar();
  const clave = "SUST:" + i.id;
  const r = await p.crear(p.propuesta.payload, clave);
  if (r.tipo === "sin_cfdi") return r.estado === "rechazado" ? p.avanzar(i, "sin_timbre") : i;
  return confirmarXml(p, i, r.remoto);
}

async function confirmarXml(p: Pasos, i: Intento, remoto: DocumentoFacturapiIsr | null) {
  if (!remoto) return i;
  const respaldo = await p.comprobar(remoto, "SUST:" + i.id);
  return respaldo ? p.avanzar(i, "emitido", respaldo) : i;
}

async function verificarCancelacion(p: Pasos, i: Intento) {
  const original = await p.original();
  const cancelacion = original.cancellation;
  const datos = cancelacion && typeof cancelacion === "object" ? cancelacion : {};
  if (["rejected", "expired"].includes(original.cancellation_status ?? "")) return p.avanzar(i, "rechazada");
  if (original.status !== "canceled" || original.cancellation_status !== "accepted"
    || !("motive" in datos) || datos.motive !== "01" || !("substitutionUUID" in datos)
    || String(datos.substitutionUUID).toUpperCase() !== i.sustituto?.toUpperCase()) return i;
  if (!await p.vigente(i)) return i;
  const acuse = await p.acuse();
  return acuse ? p.avanzar(i, "finalizada", { acuse, cerrado: new Date().toISOString() }) : i;
}

async function solicitarCancelacion(p: Pasos, i: Intento) {
  exigirVigente(await p.original());
  if (!i.proveedor_nuevo || !await p.vigente(i)) throw new Error("rep_no_vigente");
  // Reservar ANTES del DELETE. Aunque se pierda la respuesta, sólo se admiten consultas.
  const pendiente = await p.avanzar(i, "cancelando", { solicitado: new Date().toISOString() });
  await p.cancelar({ motive: "01", substitution: i.proveedor_nuevo });
  return verificarCancelacion(p, pendiente);
}

async function consultar(p: Pasos, i: Intento | null) {
  if (i?.fase === "emitiendo") return confirmarXml(p, i, await p.recuperar("SUST:" + i.id));
  if (i?.fase === "cancelando") return verificarCancelacion(p, i);
  return i;
}

function confirmar(s: Solicitud, p: Pasos) {
  if (s.confirmar !== true || s.revision !== p.revision) throw new Error("revision_obsoleta");
  if (s.sustitucion === "cancelar") {
    const i = p.intento;
    if (i?.fase !== "emitido" || !i.sustituto || s.sustituto !== i.sustituto) throw new Error("revision_obsoleta");
    return solicitarCancelacion(p, i);
  }
  const { vista } = p.propuesta;
  if (p.intento || !diferenciaRep(vista) || vista.fiscal?.conciliado === false) throw new Error("revision_obsoleta");
  return emitir(p);
}

export async function pasoSustitucion(s: Solicitud, p: Pasos) {
  const { propuesta: { vista }, revision } = p;
  let i = p.intento;
  if (s.original !== vista.original || (i && i.revision !== revision)) throw new Error("revision_obsoleta");
  if (s.sustitucion === "timbrar" || s.sustitucion === "cancelar") i = await confirmar(s, p);
  else if (s.sustitucion === "consultar") i = await consultar(p, i);
  else if (s.sustitucion !== "vista") throw new Error("accion_desconocida");
  const fase = !diferenciaRep(vista) ? "coincide" : vista.fiscal?.conciliado === false ? "bloqueada" : "preparada";
  return { ...publicarVistaRep(vista), revision, fase: i?.fase ?? fase,
    sustituto: i?.sustituto ?? null };
}
