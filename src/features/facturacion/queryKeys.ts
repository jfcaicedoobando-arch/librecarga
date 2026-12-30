import type { FacturaReferenciasInput } from "./domain/referenciasFacturaPreview";

// Query keys del módulo unificado Facturación (incluye lo que antes vivía en features/facturas).
export const facturacion = {
  historicas: (org: string | null, usuario: string | null, generacion: number, cliente: string) =>
    ["facturacion", "historicas", org, usuario, generacion, cliente] as const,
  /** Prefijo canónico del dominio (invalidación amplia). */
  all: ['facturacion'] as const,
  destinosCobros: (org: string | null, usuario: string | null, ids: readonly string[]) =>
    ["facturacion", "destinos-cobros", org, usuario, ids] as const,
  hueco: (organizationId?: string | null) => ['facturacion', 'hueco', organizationId] as const,
  huecoConteo: (organizationId: string | null) => ['facturacion', 'hueco', organizationId, 'count'] as const,
  proyeccion: (organizationId: string | null | undefined, mesKey: string) =>
    ['facturacion', 'proyeccion', organizationId, mesKey] as const,
  clienteFiscal: (clienteId?: string | null) => ['cliente_fiscal', clienteId] as const,
  clienteDefaults: (clienteId?: string | null) => ['cliente_defaults_facturacion', clienteId] as const,
  ambienteEmision: (organizationId?: string | null) => ['facturapi_credenciales', organizationId, 'ambiente'] as const,
  clientesFiscalOpts: (organizationId?: string | null) => ['clientes_fiscal_opts', organizationId] as const,
  emisorEmpresa: ['emisor-empresa'] as const,
  emisorEmpresaPdf: (documentOrganizationId: string | undefined, activeOrganizationId: string | null) =>
    ['emisor-empresa', 'pdf', documentOrganizationId, activeOrganizationId] as const,
  /** Prefijo de todas las bandejas (invalidación por dominio). */
  bandejaPrefix: () => ['facturacion', 'bandeja'] as const,
  bandejaPorTimbrar: (organizationId?: string | null) => ['facturacion', 'bandeja', 'por-timbrar', organizationId] as const,
  
  bandejaRepPendientes: (organizationId?: string | null) => ['facturacion', 'bandeja', 'rep-pendientes', organizationId] as const,
  bandejaRepsHistorico: (organizationId?: string | null) => ['facturacion', 'bandeja', 'reps-historico', organizationId] as const,
  sustitutoRep: (org: string, termino: string) => ['facturacion', 'bandeja', 'sustituto-rep', org, termino] as const,
  bandejaConteos: (organizationId?: string | null) => ['facturacion', 'bandeja', 'conteos', organizationId] as const,
  bandejaProformasListas: (organizationId?: string | null) => ['facturacion', 'bandeja', 'proformas-listas', organizationId] as const,
  bandejaProformasListasCount: (organizationId?: string | null) =>
    ['facturacion', 'bandeja', 'proformas-listas', 'count', organizationId] as const,
  dashboardEjecutivo: (organizationId?: string | null, fallback?: unknown) =>
    ['facturacion', 'dashboard-ejecutivo', organizationId, fallback] as const,
  referenciasEmbarque: (organizationId: string | null, factura?: FacturaReferenciasInput | null) =>
    ['referencias_embarque_factura', organizationId, factura?.id, factura?.organization_id,
      factura?.embarque_id, factura?.expediente, factura?.referencia_bl] as const,
  emitirFactura: ['fiscal', 'emitir-factura'] as const,
  cancelarFactura: ['fiscal', 'cancelar-factura'] as const,
  facturaManual: ['fiscal', 'factura-manual'] as const,
  eliminarBorrador: ['fiscal', 'eliminar-borrador'] as const,
  emitirNotaCredito: ['fiscal', 'emitir-nota-credito'] as const,
  cancelarNotaCredito: ['fiscal', 'cancelar-nota-credito'] as const,
  actualizarDatosTimbrado: ['fiscal', 'actualizar-datos-timbrado'] as const,
  autosaveDatosTimbrado: (facturaId?: string | null, organizationId?: string | null) =>
    ['fiscal', 'autosave-datos-timbrado', organizationId, facturaId] as const,
  guardarDefaultsCliente: ['fiscal', 'guardar-defaults-cliente'] as const,
  enviarCfdiEmail: ['fiscal', 'enviar-cfdi-email'] as const,
  emitirRep: ['fiscal', 'emitir-rep'] as const,
  cancelarRep: ['fiscal', 'cancelar-rep'] as const,
  acuseReintentar: (facturaId?: string | null) => ['factura', 'acuse-reintentar', facturaId] as const,
  repPendientes: ['rep_pendientes'] as const,
  sustitutaEstado: (nuevaId?: string | null) => ['factura-sustituta-estado', nuevaId] as const,
  sustitutasDe: (facturaId?: string | null) => ['facturas', 'sustitutas-de', facturaId] as const,
  conceptosFactura: (facturaId: string | undefined) => ['conceptos_factura', facturaId] as const,
  contactosClienteEnvio: (clienteId?: string | null) => ['contactos-cliente-envio', clienteId] as const,
  destinatarioRecordatorio: (facturaId: string | undefined, userId: string | null,
    organizationId: string | null, generation: number) =>
    ['facturacion', 'destinatario-recordatorio-v2', organizationId, userId, generation, facturaId] as const,
  /** Ola 14 · R5FE-02: claves del asistente de refacturación, antes inline en los hooks. */
  refacturacionCaso: (facturaId?: string | null) => ['refacturacion', 'caso', facturaId] as const,
  refacturacionFactura: (id?: string | null) => ['refacturacion', 'factura', id] as const,
  refacturacionFacturaPrefix: () => ['refacturacion', 'factura'] as const,
  refacturacionSimulacion: (casoId?: string | null, paso?: number) =>
    ['refacturacion', 'simulacion', casoId, paso] as const,
  refacturacionSimulacionPrefix: () => ['refacturacion', 'simulacion'] as const,
  refacturacionConsistencia: (casoId?: string | null) =>
    ['refacturacion', 'consistencia', casoId] as const,
  refacturacionExpediente: (casoId?: string | null) =>
    ['refacturacion', 'expediente', casoId] as const,
  refacturacionUltimoCaso: (facturaId?: string | null) =>
    ['refacturacion', 'ultimo-caso', facturaId] as const,
} as const;


export const facturas = {
  all: ['facturas'] as const,
  byOrg: (organizationId?: string | null) => ['facturas', organizationId] as const,
  detail: (id?: string | null) => ['facturas', 'detail', id] as const,
  pagos: (facturaId: string) => ['pagos_factura', facturaId] as const,
  estadosRep: (facturaId: string, organizacion?: string) =>
    ['pagos_factura', facturaId, 'sustituciones', ...(organizacion ? [organizacion] : [])] as const,
  pagosAll: ['pagos_factura'] as const,
  cobranza: (filtros?: unknown) => ['facturas', 'cobranza', filtros ?? null] as const,
  series: ['factura_series'] as const,
  notasCredito: (facturaId: string) => ['factura_notas_credito', facturaId] as const,
  /** N9: saldo canónico calculado por la BD (NC ya convertidas). */
  saldoServidor: (facturaId: string) => ['facturas', 'saldo-servidor', facturaId] as const,

  notasCreditoRecientes: (filtros?: unknown) => ['factura_notas_credito', 'recientes', ...(filtros === undefined ? [] : [filtros])] as const,
  envios: (facturaId?: string | null) => ['factura-envios', facturaId] as const,
  historial: (facturaId?: string | null) => ['facturas', 'historial', facturaId] as const,
  vistaFiscalManual: (captura: unknown) => ['facturas', 'manual-vista-fiscal', captura] as const,
  clientesListado: (organizationId?: string | null) => ["facturas", "clientes-listado", organizationId ?? null] as const,
  listado: (filtros: {
    organizationId?: string | null;
    search?: string;
    estado?: string;
    clienteNombre?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    page?: number;
    pageSize?: number;
  }) =>
    [
      'facturas', 'listado',
      filtros.organizationId ?? null,
      filtros.search ?? '',
      filtros.estado ?? 'todos',
      filtros.page ?? 0,
      filtros.pageSize ?? 100,
      filtros.clienteNombre ?? '',
      filtros.fechaDesde ?? '',
      filtros.fechaHasta ?? '',
    ] as const,
} as const;

export const estadoCuenta = {
  all: ["estado-cuenta"] as const,
  list: (filters: {
    clienteIds: readonly string[];
    desde?: string | null;
    hasta?: string | null;
    moneda?: string | null;
    soloConSaldo?: boolean;
  }) =>
    [
      "estado-cuenta",
      [...filters.clienteIds].sort(),
      filters.desde ?? null,
      filters.hasta ?? null,
      filters.moneda ?? "todas",
      filters.soloConSaldo ?? false,
    ] as const,
  /** KPIs agregados en el servidor (C3c) para los mismos filtros. */
  kpis: (filters: {
    clienteIds: readonly string[];
    desde?: string | null;
    hasta?: string | null;
    moneda?: string | null;
    soloConSaldo?: boolean;
  }) => [...estadoCuenta.list(filters), "kpis"] as const,
  /** Ficha del cliente (identidad + condiciones de crédito) del encabezado. */
  ficha: (clienteId?: string | null) => ["estado-cuenta", "ficha", clienteId ?? null] as const,
} as const;
