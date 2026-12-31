/**
 * Aprobación previa al pago de comisiones: Gerencia o Administración revisa y
 * aprueba la liquidación; sólo entonces Contabilidad o Tesorería la pagan.
 * Espejo de `aprobar_liquidacion_comision` y `registrar_pago_liquidacion`:
 * el servidor decide, esto sólo evita ofrecer botones que serán rechazados.
 */
export const ROLES_APRUEBAN_LIQUIDACION: readonly string[] = [
  "admin", "admin_org", "super_admin", "gerente_comercial", "gerente_operaciones",
];
export const ROLES_PAGAN_LIQUIDACION: readonly string[] = [
  "admin", "admin_org", "super_admin", "contador", "tesorero",
];

export interface LiquidacionParaAprobar {
  estado: string | null;
  fecha_pago: string | null;
  aprobada_at?: string | null;
}

export interface AccionesLiquidacion {
  etiqueta: string;
  puedeAprobar: boolean;
  puedePagar: boolean;
  puedeCancelar: boolean;
}

export function accionesLiquidacion(l: LiquidacionParaAprobar, rol: string | null | undefined): AccionesLiquidacion {
  const estado = l.estado ?? "Generada";
  const abierta = !l.fecha_pago && estado === "Generada";
  const aprobada = !!l.aprobada_at;
  const gestiona = !!rol && ROLES_PAGAN_LIQUIDACION.includes(rol);
  const aprueba = !!rol && ROLES_APRUEBAN_LIQUIDACION.includes(rol);
  return {
    etiqueta: abierta ? (aprobada ? "Aprobada · por pagar" : "Por aprobar") : estado,
    puedeAprobar: abierta && !aprobada && aprueba,
    puedePagar: abierta && aprobada && gestiona,
    puedeCancelar: abierta && gestiona,
  };
}
