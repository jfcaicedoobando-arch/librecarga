import { esUuid } from "@/lib/esUuid";
import type { EstadoRepAbierto } from "../../services/estadosRep";
import type { VistaRep } from "../../services/sustitucionRep";
import { foliosRep, nombreRep } from "./nombreRep";

export const seguimientoCancelacion = "LibreCarga revisa el estado cada 30 minutos y guarda el acuse cuando está disponible. Puedes cerrar sin repetir la solicitud.";

interface Estado {
  vista?: VistaRep;
  error: string;
  editar: boolean;
}

// Al volver a la pestaña, la lista puede haber avanzado en otra sesión.
export function permisoDesactualizado(vista?: VistaRep, seguimiento?: EstadoRepAbierto) {
  if (!seguimiento) return false;
  return vista?.fase === "preparada" || (vista?.fase === "emitido"
    && (seguimiento.fase === "cancelando" || seguimiento.fase === "rechazada"));
}

export function pasoAutorizacion(fase?: VistaRep["fase"]) {
  if (fase === "preparada") return { step: 1, totalSteps: 2 };
  if (fase === "emitido") return { step: 2, totalSteps: 2 };
  return undefined;
}

export function incidenciaCancelacion(vista: VistaRep) {
  const sat = vista.vigenciaSat;
  return vista.fase === "cancelando" && (sat?.estado === "No encontrado"
    || sat?.estatusCancelacion === "Solicitud rechazada" || sat?.estatusCancelacion === "Plazo vencido");
}

function descripcionSeguimiento(vista?: VistaRep) {
  if (vista && incidenciaCancelacion(vista)) return "Revisa el estado con Contabilidad";
  if (vista?.fase === "cancelando") return vista.vigenciaSat?.estado === "Cancelado"
    ? "Original cancelado ante el SAT · Acuse pendiente" : "Cancelación en trámite · Acuse pendiente";
  if (vista?.fase === "finalizada") return "Original cancelado · Acuse guardado";
  if (vista?.fase === "emitido") return "Sustituto timbrado · Revisa la situación del original";
  return "Conserva el cobro y su conciliación bancaria.";
}

export function encabezado({ error, vista }: Estado, folio: string, seguimiento?: EstadoRepAbierto) {
  const enCurso = seguimiento || vista?.sustituto || vista?.fase === "emitiendo";
  const coincide = !seguimiento?.sustituto || seguimiento.sustituto.toUpperCase() === vista?.sustituto?.toUpperCase();
  const nuevo = vista?.sustituto && coincide ? seguimiento?.folio : null;
  const titulo = enCurso ? "Seguimiento · " + foliosRep(folio, nuevo) : "Sustituir " + nombreRep(folio);
  const descripcion = error && enCurso ? "Actualiza el estado sin repetir la solicitud." : descripcionSeguimiento(vista);
  return { titulo, descripcion, nuevo };
}

// Sólo el servidor acredita el XML con relación 04. La señal vale para esta consulta y este par de UUID.
export function cancelacionVinculada(vista: VistaRep) {
  const sat = vista.vigenciaSat;
  return vista.cancelacionPorSustitucion === true && vista.fase === "emitido" &&
    sat?.estado === "Vigente" && sat.cancelabilidad === "No cancelable" && sat.estatusCancelacion === null &&
    !!sat.consultadoEl && sat.original.toUpperCase() === vista.original && vista.fiscal?.conciliado !== false &&
    esUuid(vista.original) && esUuid(vista.sustituto) && vista.sustituto?.toUpperCase() !== vista.original;
}

export function conflictoSat(vista?: VistaRep) {
  if (vista?.cancelacionPorSustitucion === true) return !cancelacionVinculada(vista);
  const sat = vista?.vigenciaSat;
  return sat?.estado === "Cancelado" || sat?.estado === "No encontrado" ||
    sat?.cancelabilidad === "No cancelable" || sat?.estatusCancelacion === "En proceso";
}

export function autorizacion({ error, vista, editar }: Estado) {
  if (conflictoSat(vista)) return { emitir: false, cancelar: false };
  const emitir = !error && vista?.fase === "preparada" && !editar && vista.fiscal?.conciliado !== false;
  const cancelar = !error && vista?.fase === "emitido";
  return { emitir, cancelar };
}
