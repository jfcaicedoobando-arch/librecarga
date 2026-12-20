interface PricingScopeKey { organizationId: string | null; userId: string | null; generation: number }

export const cotizaciones = {
  all: ['cotizaciones'] as const,
  byOrg: (organizationId?: string | null) => ['cotizaciones', organizationId] as const,
  aceptadas: (organizationId?: string | null) => ['cotizaciones', 'aceptadas', organizationId] as const,
  detail: (id: string) => ['cotizaciones', id] as const,
  handoverPendiente: ['cotizaciones', 'handover-programado'] as const,
  handover: (id: string, organizationId: string | null, updatedAt: string) =>
    ['cotizaciones', 'handover', organizationId, id, updatedAt] as const,
  coordinadores: (organizationId: string | null) => ['cotizaciones', 'coordinadores', organizationId] as const,
  handoverProveedores: (organizationId: string | null, agenteId: string | null, navieraId: string | null, costosId: string | null = null) =>
    ['cotizaciones', 'handover-proveedores', organizationId, agenteId, navieraId, costosId] as const,
  pdfPreview: (id: string, organizationId: string | null) => [...pdfPreviewCotizacion(id), organizationId] as const,
  vistaFiscal: (scope: PricingScopeKey, clienteId: string | null, cotizacionId: string | null, firma: string) =>
    ['cotizaciones', 'vista-fiscal', scope.organizationId, scope.userId, scope.generation, clienteId, cotizacionId, firma] as const,
  costos: (id: string) => ['cotizacion_costos', id] as const,
  costosSnapshot: (id: string) => ['cotizacion_costos', id, 'snapshot'] as const,
  folio: (id: string) => ['cotizaciones', 'folio', id] as const,
  origenLcl: (id: string) => ['cotizaciones', id, 'origen-lcl'] as const,
  /** Filtros precargados del buscador de tarifas de la cotización. */
  filtrosTarifa: (cotizacionId: string) =>
    ['cotizacion', cotizacionId, 'filtros-tarifa'] as const,
  envios: (cotizacionId?: string) => ['cotizacion-envios', cotizacionId] as const,
  estadoHandover: (id: string, tarifaId: string | null, updatedAt?: string) =>
    ['cotizaciones', 'estado-handover', id, tarifaId, updatedAt] as const,
  tarifaVinculadaRoot: ['cotizacion', 'tarifa-vinculada'] as const,
  tarifaVinculada: (tarifaId: string | null) => ['cotizacion', 'tarifa-vinculada', tarifaId] as const,
  opcionesPricing: (scope: PricingScopeKey, oportunidadId?: string | null, clienteId?: string | null) =>
    ['cotizacion', 'opciones-pricing', scope.organizationId, scope.userId, scope.generation, oportunidadId ?? null, clienteId ?? null] as const,
  contextoPricing: (scope: PricingScopeKey, oportunidadId: string | null, solicitudId: string | null, tarifaId: string | null) =>
    ['cotizacion', 'contexto-pricing', scope.organizationId, scope.userId, scope.generation, oportunidadId, solicitudId, tarifaId] as const,
  prefillTarifaPricing: (tarifaId: string | null) => ['cotizacion', 'prefill-tarifa-pricing', tarifaId] as const,
  prefillTarifaAerea: (organizationId: string | null | undefined, tarifaId: string | null, solicitudId: string | null) =>
    ['cotizacion', 'prefill-tarifa-aerea', organizationId, tarifaId, solicitudId] as const,
  prefillAlmacenaje: (organizationId: string | null | undefined, tarifaId: string | null, solicitudId: string | null) =>
    ['cotizacion', 'prefill-almacenaje', organizationId, tarifaId, solicitudId] as const,
  tarifaAlmacenaje: (organizationId: string | null, tarifaId: string | null) =>
    ['cotizacion', 'tarifa-almacenaje', organizationId, tarifaId] as const,
  tarifaAlmacenajeRecargos: (organizationId: string | null | undefined, tarifaId: string | null | undefined) =>
    ['cotizacion', 'tarifa-almacenaje-recargos', organizationId ?? null, tarifaId ?? null] as const,
  pendientesReaprobacion: {
    all: ['cotizaciones', 'pendientes-reaprobacion', 'all'] as const,
    mias: (email: string | null, organizationId: string | null) =>
      ['cotizaciones', 'pendientes-reaprobacion', 'mias', email, organizationId] as const,
  },
  // P3 (v13.297.0): Versiones (snapshots inmutables) por cotización.
  versiones: (cotizacionId: string) => ['cotizacion_versiones', cotizacionId] as const,
  // YG-03: listado paginado server-side + agregados (KPIs, conteos por segmento).
  paged: (organizationId?: string | null) => ['cotizaciones', 'paged', organizationId] as const,
  paginadasList: (organizationId: string | null, operadorEmail: string | null) =>
    ['cotizaciones', 'paginadas', organizationId, operadorEmail] as const,
  agregados: (organizationId?: string | null, segmento?: string) =>
    ['cotizaciones', 'agregados', organizationId, segmento] as const,
  agregadosList: (organizationId: string | null, segmento: string, incluirInactivas: boolean) =>
    ['cotizaciones', 'agregados', organizationId, segmento, incluirInactivas] as const,
} as const;

export const productosCatalogo = (organizationId?: string | null) =>
  ['productos_catalogo', organizationId] as const;

export const pdfPreviewCotizacion = (id: string) => ['pdf-preview-cotizacion', id] as const;

// P2 (v13.295.0): Plantillas de cotización.
export const cotizacionPlantillas = {
  all: ['cotizacion_plantillas'] as const,
  byOrg: (organizationId?: string | null) => ['cotizacion_plantillas', organizationId] as const,
  detail: (id: string) => ['cotizacion_plantillas', 'detail', id] as const,
} as const;
