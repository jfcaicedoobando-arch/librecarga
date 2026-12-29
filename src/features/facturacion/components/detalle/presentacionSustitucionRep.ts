import type { EstadoRepAbierto } from "../../services/estadosRep";
import type { VistaRep } from "../../services/sustitucionRep";
import { foliosRep, nombreRep } from "./nombreRep";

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

export function encabezado({ error, vista }: Estado, folio: string, seguimiento?: EstadoRepAbierto) {
  const enCurso = seguimiento || vista?.sustituto || vista?.fase === "emitiendo";
  const nuevo = vista?.sustituto ? seguimiento?.folio : null;
  const titulo = enCurso ? "Seguimiento · " + foliosRep(folio, nuevo) : "Sustituir " + nombreRep(folio);
  const descripcion = error && enCurso ? "Actualiza el estado sin repetir la solicitud."
    : vista?.fase === "cancelando" ? "Cancelación en trámite · Acuse pendiente"
    : vista?.fase === "emitido" ? "Sustituto timbrado · Revisa la situación del original"
    : "Conserva el cobro y su conciliación bancaria.";
  return { titulo, descripcion, nuevo };
}

export function conflictoSat(vista?: VistaRep) {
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
