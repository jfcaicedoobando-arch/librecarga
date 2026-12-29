import { notifyError, notifyInfo, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { errorToastIdentity } from "@/lib/ui/appFeedback.dedupe";
import type { AccionSustitucion, VistaRep } from "../../services/sustitucionRep";
import { formatCurrency } from "@/lib/formatters";
import { tituloTimbrado } from "../../utils/uuidCorto";
import { nombreRep } from "./nombreRep";
import { conflictoSat } from "./presentacionSustitucionRep";

const mensajes = {
  preparada: {
    titulo: "Propuesta disponible", tono: "info",
    texto: "El sustituto se vinculará al original con la clave 04.",
  },
  coincide: {
    titulo: "Importes coincidentes", tono: "info",
    texto: "El importe coincide con el cobro. Si necesitas corregir otro dato, solicita una revisión a Contabilidad.",
  },
  bloqueada: {
    titulo: "Falta vincular el abono", tono: "warning",
    texto: "Antes de timbrar, vincula el abono al cobro existente en Tesorería y revisa la fecha. No registres otro cobro.",
  },
  emitiendo: {
    titulo: "REP sustituto pendiente de confirmación", tono: "warning",
    texto: "Falta confirmar el timbrado o validar el XML. Usa «Actualizar estado». No vuelvas a timbrar.",
  },
  sin_timbre: {
    titulo: "Timbrado del sustituto rechazado", tono: "warning",
    texto: "El proveedor rechazó el timbrado. Revisa con Contabilidad los datos y la vigencia del original.",
  },
  emitido: {
    titulo: "REP sustituto timbrado", tono: "success",
    texto: "XML verificado. Falta cancelar el original con motivo 01.",
  },
  cancelando: {
    titulo: "Cancelación del original pendiente", tono: "warning",
    texto: "Falta confirmar la cancelación del original y guardar el acuse XML. Usa «Actualizar estado» sin repetir la solicitud.",
  },
  rechazada: {
    titulo: "Cancelación rechazada o vencida", tono: "warning",
    texto: "La cancelación fue rechazada o venció. Entrega ambos UUID a Contabilidad. No vuelvas a timbrar.",
  },
  finalizada: {
    titulo: "Sustitución del REP completada", tono: "success",
    texto: "Sustitución completada. Se guardaron el XML nuevo y el acuse. El cobro y su conciliación se conservaron.",
  },
} satisfies Record<VistaRep["fase"], { titulo: string; tono: "success" | "warning" | "info"; texto: string }>;

export function instruccionRep(vista: VistaRep) {
  if (["preparada", "emitido", "coincide", "bloqueada"].includes(vista.fase) && conflictoSat(vista)) {
    return "Sustitución detenida. Revisa con Contabilidad el estado del REP original ante el SAT.";
  }
  if (vista.fase === "bloqueada") return `El cobro de ${formatCurrency(vista.recibido, vista.moneda)} ya existe. Antes de timbrar, vincula el abono en Tesorería y comprueba la fecha.`;
  if (vista.fiscal && vista.fase === "coincide") return "La factura y el REP coinciden. No se requiere una sustitución.";
  return mensajes[vista.fase].texto;
}

// Usa la misma identidad que notifyError para reemplazar el aviso previo en ambos sentidos.
function identidad(pagoId: string) {
  const opciones = { method: "SUSTITUCION_REP", context: { pagoId } };
  return { ...opciones, id: errorToastIdentity(opciones, opciones.method), position: "top-right" as const };
}

export function avisarSustitucion(pagoId: string, folio: string, vista: VistaRep) {
  const { fase, sustituto } = vista;
  const { titulo, tono } = mensajes[fase];
  const avisar = tono === "success" ? notifySuccess : tono === "warning" ? notifyWarning : notifyInfo;
  avisar(undefined, {
    ...identidad(pagoId),
    phase: fase,
    title: fase === "emitido" ? tituloTimbrado(titulo, sustituto) : titulo,
    description: nombreRep(folio) + " · " + instruccionRep(vista),
    duration: fase === "emitiendo" || fase === "cancelando" ? 15000 : 8000,
  });
}

const errores = {
  timbrar: "No se pudo confirmar el timbrado del sustituto",
  cancelar: "No se pudo confirmar la cancelación del original",
  consultar: "No se pudo consultar el estado de la sustitución",
};

export function avisarErrorSustitucion(pagoId: string, accion: Exclude<AccionSustitucion, "vista">, error: unknown) {
  notifyError(undefined, {
    ...identidad(pagoId),
    phase: accion,
    title: errores[accion],
    description: "Usa «Actualizar estado» sin repetir la solicitud. Si el problema continúa, avisa a Contabilidad.",
    error,
  });
}
