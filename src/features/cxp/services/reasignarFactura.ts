import { z } from "zod";
import { consultarAG06, decidirAG06, type PropuestaAG06 } from "@/services/ag06";
import { clienteConciliacion } from "@/services/conciliacion2027";

const referencia = z.string().nullable();
const formato = z.object({
  estado: z.literal("propuesta"), version: z.string().regex(/^[0-9a-f]{64}$/),
  factura: z.uuid(), folio: z.string(), folioProveedor: z.string(), proveedor: z.string(),
  moneda: z.string(), total: z.number().positive(), importe: z.number().positive(), saldo: z.literal(0),
  origen: z.uuid(), destino: z.uuid(), costoOrigen: z.uuid(), costo: z.uuid(),
  expedienteOrigen: z.string(), expedienteDestino: z.string(), conceptoOrigen: z.string(), conceptoDestino: z.string(),
  blOrigen: referencia, blDestino: referencia, houseOrigen: referencia, houseDestino: referencia,
  contenedorOrigen: referencia, contenedorDestino: referencia, adjuntos: z.number().int(), porRevisar: z.number().int(),
});

export type CambioEmbarque = z.infer<typeof formato>;
type Destino = { destino: string; costo: string };
type Entrada = { factura: string } & ({ solicitud: string } | Destino);
export type Revision = {
  cambio: CambioEmbarque;
  propuesta?: Pick<PropuestaAG06, "id" | "estado" | "version"> & { motivo: string };
};

const mensajes: Record<string, string> = {
  AG06_FACTURA_INCOMPATIBLE: "La factura debe estar aprobada y liquidada en un embarque distinto.",
  AG06_EMBARQUES_NO_DISPONIBLES: "Verifica que ambos embarques estén abiertos. Si alguno está cerrado, solicita su reapertura.",
  AG06_PERIODO_CERRADO: "El periodo contable de la factura o del ajuste está cerrado.",
  AG06_PAUSA_REQUERIDA: "La corrección requiere conciliación habilitada y envíos a LibrePaq en pausa.",
  AG06_AJUSTE_INCOMPATIBLE: "Solo se reasignan facturas cubiertas por completo con ajustes, sin otros vínculos financieros.",
  AG06_ASIGNACION_PARCIAL: "Verifica que todo el subtotal corresponda a un solo costo sin otras facturas vinculadas.",
  AG06_COSTO_DESTINO: "Selecciona un costo pendiente y libre del mismo proveedor, moneda e importe.",
  AG06_ADJUNTO_DIVERGENTE: "Revisa los documentos vinculados en el buzón de compras.",
  AG06_REASIGNAR_VERSION: "Cambiaron los datos. Vuelve a revisar la reasignación.",
  AG06_REASIGNAR_PERMISO: "Tu perfil no puede aprobar la reasignación en esta organización.",
};

export class ErrorReasignacion extends Error {
  readonly expected = true;
}

export function mensajeReasignacion(error: unknown) {
  return error instanceof ErrorReasignacion ? error.message
    : "No se pudo verificar la operación. Consulta la factura y el historial antes de reintentar.";
}

async function manual(factura: string, destino: Destino, confirmar?: { version: string; motivo: string; intento: string }) {
  const { data, error } = await clienteConciliacion().rpc("ag06_reasignar", {
    p_factura: factura, p_destino: destino.destino, p_costo: destino.costo,
    p_version: confirmar?.version ?? null, p_motivo: confirmar?.motivo ?? null, p_intento: confirmar?.intento ?? null,
  });
  if (error) throw new ErrorReasignacion(mensajes[error.message] ?? mensajeReasignacion(null));
  return data;
}

function corresponde(p: PropuestaAG06, id: string, cambio: CambioEmbarque) {
  return p.id === id && p.accion === "reasignar" && p.datos.factura === cambio.factura &&
    p.datos.destino === cambio.destino && (p.datos.costo ?? cambio.costo) === cambio.costo;
}

export async function revisarReasignacion(entrada: Entrada): Promise<Revision> {
  const error = new ErrorReasignacion("La propuesta no corresponde a esta factura o ya no está disponible.");
  const p = "solicitud" in entrada ? await consultarAG06(entrada.solicitud) : undefined;
  const resumen = "solicitud" in entrada ? p?.resumen : await manual(entrada.factura, entrada);
  const resultado = formato.safeParse(resumen);
  if (!resultado.success || resultado.data.factura !== entrada.factura) throw error;
  const cambio = resultado.data;
  if ("solicitud" in entrada) {
    if (!p || !corresponde(p, entrada.solicitud, cambio) || typeof p.datos.motivo !== "string") throw error;
    return { cambio, propuesta: { id: p.id, estado: p.estado, version: p.version, motivo: p.datos.motivo.trim() } };
  }
  if (cambio.costo !== entrada.costo || cambio.destino !== entrada.destino) throw error;
  return { cambio };
}

export async function decidirReasignacion({ cambio, propuesta }: Revision, aprobar: boolean, motivo: string, intento: string) {
  if (!propuesta && !aprobar || propuesta && propuesta.estado !== "pendiente") {
    throw new ErrorReasignacion("La propuesta no está pendiente.");
  }
  const respuesta = propuesta ? await decidirAG06(propuesta.id, propuesta.version, aprobar)
    : await manual(cambio.factura, cambio, { version: cambio.version, motivo: motivo.trim(), intento });
  const esperado = aprobar ? z.object({
    estado: z.literal("registrado"), factura: z.literal(cambio.factura), destino: z.literal(cambio.destino),
    costo: z.literal(cambio.costo), version: z.literal(cambio.version),
  }) : z.object({ estado: z.literal("rechazada") });
  if (!esperado.safeParse(respuesta).success) throw new ErrorReasignacion(mensajeReasignacion(null));
}
