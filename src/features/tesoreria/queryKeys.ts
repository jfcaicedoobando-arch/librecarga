export const tesoreria = {
  traspasoHistorico: (cuenta: string, linea: string, version: string, solicitud: string) =>
    ["tesoreria", "traspaso-historico", cuenta, linea, version, solicitud] as const,
  pagoHistorico: (org: string, usuario: string | null, generacion: number, propuesta: string,
    origen: { cuenta: string; linea: string; version?: string; documento?: number | null; resto: number }) =>
    ["tesoreria", "pago-historico", org, usuario, generacion, propuesta, origen] as const,
  revisionLote: (scope: string) => ["tesoreria", "revision-lote", scope] as const,
  conexionesMcp: (org: string, persona: string) => ["tesoreria", "conexiones-mcp", org, persona] as const,
  permisosRepMcp: (org: string, persona: string, tipo = "sustitucion") => ["tesoreria", "permisos-rep-mcp", org, persona, tipo] as const,
  mcp: (org: string, persona: string, cuenta: string, id: string) => ["tesoreria", "mcp", org, persona, cuenta, id] as const,
  contrapartes: (cuenta: string, linea: string) => ["tesoreria", "contrapartes", cuenta, linea] as const,
  estadosPdf: (org: string, cuenta: string, mes: string) => ["tesoreria", "estados-pdf", org, cuenta, mes] as const,
  evidencias:(id:string,mes:string)=>["tesoreria","evidencias",id,mes] as const,
  vinculosPdfAll: ["tesoreria", "vinculos-pdf"] as const,
  all: ["tesoreria"] as const,
  cuentas: (activas?: boolean, org?: string | null) => ["tesoreria", "cuentas", activas, org ?? null] as const,
  cuentasAll: ["tesoreria", "cuentas"] as const,
  saldosCuentas: ["tesoreria", "saldos-cuentas"] as const,
  saldosCuentasPorOrg: (organizationId: string | null) =>
    ["tesoreria", "saldos-cuentas", organizationId ?? "none"] as const,
  candidatos: (movId?: string | null) => ["tesoreria", "candidatos", movId] as const,
  /** FIX C3c: resumen de conciliación agregado en el servidor. */
  conciliacionResumen: (cuentaId: string | null) =>
    ["tesoreria", "conciliacion-resumen", cuentaId ?? "none"] as const,
  /** Estado de cuenta bancario por cuenta y periodo. */
  estadoCuenta: (cuentaId: string | null, desde: string, hasta: string) =>
    ["tesoreria", "estado-cuenta", cuentaId ?? "none", desde, hasta] as const,
  /** Libro maestro de pagos (cobros + pagos + anticipos) por periodo. */
  libroPagos: (desde: string, hasta: string, organizationId?: string | null) =>
    ["tesoreria", "libro-pagos", desde, hasta, organizationId] as const,
  /** Indica si la cuenta ya tiene movimientos (bloquea cambio de moneda). */
  tieneMovimientos: (cuentaId: string | null) =>
    ["tesoreria", "tiene-movimientos", cuentaId] as const,
  /** Detalle de un pago: movimiento bancario conciliado + facturas aplicadas. */
  pagoDetalle: (tipo: string | null, id: string | null) =>
    ["tesoreria", "pago-detalle", tipo ?? "none", id ?? "none"] as const,



  movimientos: (cuentaId: string | null, filtros?: unknown) =>
    ["tesoreria", "movimientos", cuentaId, filtros ?? null] as const,
  /** Conteo de movimientos sin conciliar de toda la organización. */
  movimientosPendientes: (organizationId: string | null) =>
    ["tesoreria", "movimientos-pendientes", organizationId ?? "none"] as const,
  resumen: (organizationId?: string | null) =>
    ["tesoreria", "resumen", organizationId] as const,
  flujoProyectado: (dias = 90) =>
    ["tesoreria", "flujo-proyectado", dias] as const,
  /**
   * MNY-NEW-05: `claveTc` distingue el juego de tasas (USD/EUR/fecha) usado en
   * el cálculo, para que la llegada del TC no reutilice un flujo sin divisas.
   */
  flujoProyectadoPorOrg: (
    dias: number,
    organizationId: string | null,
    claveTc: string | null = null,
  ) =>
    ["tesoreria", "flujo-proyectado", dias, organizationId ?? "none", claveTc ?? "tc-pendiente"] as const,
  pagosProgramables: ["tesoreria", "pagos-programables"] as const,
} as const;

export function consultaTesoreria(base: readonly unknown[], sesion: {
  userId: string | null; organizationId: string | null; generation: number;
}) {
  return [...base, sesion.organizationId, sesion.userId, sesion.generation] as const;
}
