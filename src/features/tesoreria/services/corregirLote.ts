import { z } from "zod";
import { validarCobroLote } from "@/features/facturacion";
import { toDbJson } from "@/lib/supabase/cast";
import { clienteConciliacion } from "@/services/conciliacion2027";

const respuesta = z.object({
  estado: z.enum(["propuesta", "registrado"]),
  version: z.string().regex(/^[0-9a-f]{64}$/),
  antes: z.number().positive(), despues: z.number().positive(), ajuste: z.number().nonnegative(),
  diferencia: z.number().positive(), cartera: z.number().nonnegative(), fecha: z.string(),
  moneda: z.string(), tc: z.number().nullable(), forma: z.string(), factura: z.string(),
  soporte: z.boolean(), verificado: z.boolean(),
  facturas: z.array(z.object({
    id: z.string(), folio: z.string(), antes: z.number(), despues: z.number(),
    cotejada: z.boolean(), metodo: z.string().nullable(),
  })),
});
export type RevisionLote = z.infer<typeof respuesta>;

const mensajes: Record<string, string> = {
  AG09_PAUSA: "La corrección requiere el piloto activo y el envío contable en pausa.",
  AG09_PERIODO: "Verifica la fecha del depósito, la apertura de cuenta y el periodo contable.",
  AG09_AJUSTE: "Identifica y autoriza el cargo ignorado exacto. Verifica que no figure en el PDF.",
  AG09_FISCAL: "Hay un REP, una nota de crédito u otro pago relacionado. Consulta a Contabilidad.",
  AG09_DEPENDENCIAS: "Contabilidad debe revisar las comisiones, el embarque o los envíos vinculados.",
  AG09_MONEDA: "Verifica la factura, el cliente, la moneda y el tipo de cambio documentado.",
  AG09_VERSION: "Cambió el lote o su soporte. Revisa de nuevo antes de confirmar.",
  AG09_APLICADO: "Ya existe una aplicación bancaria. Revisa el historial de vínculos.",
  AG09_REPARTO: "El cobro elegido debe seguir siendo positivo. Revisa la factura y el reparto.",
};

interface Solicitud {
  cuenta: string; pago: string; ajuste: string | null; motivo: string; tratamiento: string;
}
interface Confirmacion { version: string; solicitud: string; autorizarAjuste: boolean }

export async function corregirLote(
  linea: string, movimiento: string, datos: Solicitud, confirmar?: Confirmacion,
) {
  const { data, error } = await clienteConciliacion().rpc("banco_corregir_lote", {
    p_linea: linea, p_movimiento: movimiento,
    p_datos: toDbJson({ ...datos, accion: confirmar ? "confirmar" : "previsualizar", ...confirmar }),
  });
  if (error) throw new Error(mensajes[error.message] ?? "No se pudo verificar el lote. Actualiza el estado bancario.");
  const r = respuesta.safeParse(data);
  if (!r.success || r.data.estado !== (confirmar ? "registrado" : "propuesta")) {
    throw new Error("Resultado incierto. Revisa el historial antes de reintentar.");
  }
  return r.data;
}

export function validarReparto(r: RevisionLote, cuenta: string, moneda: string) {
  // Al sustituir un pago, la parte ya aplicada es también el límite de la reducción.
  return validarCobroLote(
    r.facturas.map(f => ({ factura_id: f.id, numero: f.folio, saldo: f.antes,
      fecha_vencimiento: null, metodo_pago: f.metodo })),
    r.facturas.map(f => ({ factura_id: f.id, monto: f.despues })),
    r.despues,
    { cuentaId: cuenta, monedaCuenta: moneda, moneda: r.moneda, fecha: r.fecha, tcAplicable: r.tc, formaPago: r.forma },
  ).error;
}
