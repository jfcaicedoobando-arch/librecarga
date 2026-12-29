import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";
import { toDbJson } from "@/lib/supabase/cast";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import {
  comprobarPareja, detalleFx, ErrorFx, mismosExtremos, paresFx, propuestaFx, vistaFx,
  type DetalleFx, type ParFx, type PropuestaFx, type SeleccionFx, type VistaFx,
} from "../domain/traspasoHistorico";

const errores: Record<string, string> = {
  LC_FX_REVISAR: "Los datos cambiaron. Actualiza y coteja de nuevo ambas cuentas.",
  LC_FX_EXISTENTE: "Ya existe un registro posible. Revisa ambos auxiliares antes de continuar.",
  LC_FX_PERIODO: "Comprueba que ambas cuentas estén abiertas para la fecha del traspaso.",
  LC_FX_ACCESO: "Comprueba tu empresa activa y tus permisos de Tesorería.",
  LC_FX_DATOS: "Revisa las dos líneas bancarias y el motivo de la operación.",
  LC_FX_AMBIGUA: "Hay más de una coincidencia. Revisa ambas referencias con Tesorería.",
  MCP_REVISAR: "La propuesta cambió o venció. Solicita otra después de comprobar el historial.",
};
const sinCerteza = "No se pudo verificar el resultado. Consulta el historial de ambas cuentas antes de reintentar.";
export const avisoFx = (error: unknown) => error instanceof ErrorFx ? error.message : sinCerteza;

async function rpc(accion: string, datos: object) {
  const sesion = captureAuthDataScope();
  sesion.assertCurrent();
  const { data, error } = await clienteConciliacion().rpc("fx_traspaso", {
    p_accion: accion, p_datos: toDbJson(datos),
  });
  sesion.assertCurrent();
  if (error) throw new ErrorFx(errores[error.message] ?? sinCerteza);
  return data;
}

export interface ExpedienteFx {
  par?: ParFx;
  propuesta?: PropuestaFx;
  detalle?: DetalleFx;
}

export async function consultarDetalleFx(traspaso: string) {
  const d = detalleFx.parse(await rpc("detalle", { traspaso: z.guid().parse(traspaso) }));
  if (d.traspaso !== traspaso) throw new ErrorFx(sinCerteza);
  return d;
}

async function detalleActual(op: SeleccionFx, par: ParFx) {
  const d = await consultarDetalleFx(z.guid().parse(par.traspaso));
  if (!mismosExtremos(d, par)) throw new ErrorFx(sinCerteza);
  comprobarPareja(d, op);
  return d;
}

async function consultarPropuesta(op: SeleccionFx, id: string): Promise<ExpedienteFx> {
  const p = propuestaFx.parse(await rpc("propuesta", { id: z.uuid().parse(id) }));
  if (p.id !== id || p.resumen.linea !== op.linea.id || p.resumen.cuenta !== op.cuenta) {
    throw new ErrorFx("La propuesta corresponde a otra cuenta o línea bancaria. Revisa el enlace.");
  }
  if (p.estado === "registrada") {
    const registro = p.acuse?.resultado;
    if (!registro || !mismosExtremos(p.resumen, registro)) throw new ErrorFx(sinCerteza);
    return { detalle: await detalleActual(op, registro), propuesta: p };
  }
  if (p.estado === "pendiente") comprobarPareja(p.resumen, op);
  return { propuesta: p };
}

export async function consultarFx(op: SeleccionFx, solicitud: string): Promise<ExpedienteFx> {
  if (solicitud) return consultarPropuesta(op, solicitud);
  const { cuenta, linea: l } = op;
  const r = paresFx.parse(await rpc("pares", { cuenta, linea: l.id, inicio: l.fecha, fin: l.fecha }));
  if (r.truncado || r.pares.length > 1) throw new ErrorFx(errores.LC_FX_AMBIGUA);
  const par = r.pares[0];
  if (!par) return {};
  if (par.cuenta !== cuenta || par.linea !== l.id) throw new ErrorFx(errores.LC_FX_REVISAR);
  if (par.estado === "registrado" || par.estado === "revertido") return { detalle: await detalleActual(op, par) };
  return { par };
}

const datosPar = (p: ParFx) => ({ cuenta: p.cuenta, linea: p.linea, contraparte: p.contraparte });
export async function revisarFx(op: SeleccionFx, par: ParFx) {
  const r = vistaFx.parse(await rpc("vista", datosPar(par)));
  comprobarPareja(r, op);
  if (!mismosExtremos(r, par)) throw new ErrorFx(errores.LC_FX_REVISAR);
  return r;
}

export type DecisionFx =
  | { accion: "registrar"; vista: VistaFx; clave: string; motivo: string }
  | { accion: "aprobar" | "rechazar"; propuesta: PropuestaFx }
  | { accion: "revertir"; detalle: DetalleFx; motivo: string };

function datosDecision(d: DecisionFx) {
  if ("propuesta" in d) return { id: d.propuesta.id, version: d.propuesta.version };
  const motivo = z.string().trim().min(20).max(400).parse(d.motivo);
  if (d.accion === "revertir") return { traspaso: d.detalle.traspaso, revision: d.detalle.version, motivo };
  return { ...datosPar(d.vista), revision: d.vista.version, clave: d.clave, motivo };
}

export async function decidirFx(op: SeleccionFx, d: DecisionFx): Promise<DetalleFx | null> {
  const datos = await rpc(d.accion, datosDecision(d));
  if (d.accion === "rechazar") {
    z.object({ estado: z.literal("rechazada") }).parse(datos);
    return null;
  }
  const r = detalleFx.parse(datos);
  comprobarPareja(r, op);
  const anterior = "propuesta" in d ? d.propuesta.resumen : d.accion === "registrar" ? d.vista : d.detalle;
  if (!mismosExtremos(anterior, r)) throw new ErrorFx(sinCerteza);
  if (d.accion === "revertir") {
    if (r.estado !== "revertido" || r.traspaso !== d.detalle.traspaso) throw new ErrorFx(sinCerteza);
  } else if (r.estado !== "registrado" || r.origen.pendiente !== 0 || r.destino.pendiente !== 0) {
    throw new ErrorFx(sinCerteza);
  }
  return r;
}
