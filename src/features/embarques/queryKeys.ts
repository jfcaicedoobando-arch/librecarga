export const embarques = {
  consolidacion: (org: string, id: string, persona: string | null, generacion: number) =>
    ["embarques", "consolidacion", org, id, persona, generacion] as const,
  terminacion: (org: string, persona: string, rol: string, id: string, adjuntos: string) =>
    ['embarques', 'terminacion', org, persona, rol, id, adjuntos] as const,
  margenServicioRoot: (org: string) => ['embarques', 'margen-servicio', org] as const,
  margenServicio: (org: string, persona: string, rol: string, mes: string, pagina: number) =>
    ['embarques', 'margen-servicio', org, persona, rol, mes, pagina] as const,
  etiquetasMargenRoot: ['embarques', 'etiquetas-margen'] as const,
  responsablesOrg: (organizationId: string | null | undefined) =>
    ['embarques', 'responsables-org', organizationId ?? null] as const,
  etiquetasMargen: (org: string | null, user: string | undefined, role: string | null | undefined, ids: string[]) =>
    ['embarques', 'etiquetas-margen', org, user, role, ids] as const,
  fiscalGuardado: (id: string, org: string | null, user: string | undefined, revision: string) =>
    ['conceptos_venta', id, 'fiscal', org, user, revision] as const,
  fiscalPreview: (contexto: string) => ['embarques', 'fiscal-preview', contexto] as const,
  all: ['embarques'] as const,
  aprobacionMargen: (
    organizationId: string | null | undefined,
    userId: string | undefined,
    effectiveRole: string | null | undefined,
    id: string,
  ) => ['embarque-aprobacion-margen', organizationId, userId, effectiveRole, id] as const,
  demorasPorAutorizarRoot: ['embarques', 'demoras-por-autorizar'] as const,
  demorasPorAutorizar: (organizationId: string | null | undefined, embarqueId: string) =>
    ['embarques', 'demoras-por-autorizar', organizationId, embarqueId] as const,
  fechaEntrega: (
    organizationId: string | null | undefined,
    userId: string | null | undefined,
    role: string | null | undefined,
    generation: number,
    embarque: string,
  ) => ['embarques', 'fechaEntrega', organizationId, userId, role, generation, embarque] as const,
  demorasBandejaRoot: ['embarques', 'demoras-bandeja'] as const,
  demorasBandeja: (organizationId: string | null | undefined, filtro: string | undefined) =>
    ['embarques', 'demoras-bandeja', organizationId ?? null, 'filas', filtro ?? 'todos'] as const,
  demorasAvance: (organizationId: string | null | undefined) =>
    ['embarques', 'demoras-bandeja', organizationId ?? null, 'avance'] as const,
  list: (filters: Record<string, unknown>) => ['embarques', 'list', filters] as const,
  detail: (id: string) => ['embarques', id] as const,
  detallePorExpediente: (expediente: string, organizationId: string | null) =>
    ['embarques', 'detalle-por-expediente', organizationId, expediente] as const,
  fullRoot: ['embarques', 'full'] as const,
  full: (id?: string) => ['embarques', 'full', id] as const,
  expedientesCliente: (clienteId?: string | null, organizationId?: string | null) =>
    ['embarques', 'expedientes-cliente', clienteId, organizationId] as const,
  /** Sin `id` devuelve el prefijo raíz (invalidación de todos los embarques). */
  conceptosVenta: (id?: string) => ['conceptos_venta', ...(id ? [id] : [])] as const,
  conceptosCosto: (id?: string) => ['conceptos_costo', ...(id ? [id] : [])] as const,
  conceptosVentaDetalle: (id: string) => ['conceptos_venta', id, 'detalle'] as const,
  conceptosCostoDetalle: (id: string) => ['conceptos_costo', id, 'detalle'] as const,
  /**
   * P2-4 — Existencia de conceptos `demoras_auto` persistidos. Cuelga del
   * prefijo `conceptos_costo/<id>` para que las mutaciones de demoras (que ya
   * invalidan ese prefijo) la refresquen sin invalidaciones extra.
   */
  demorasAutoExistentes: (id?: string) =>
    ['conceptos_costo', ...(id ? [id] : []), 'demoras-auto'] as const,

  proveedoresDelEmbarque: (id?: string) => ['embarques', 'proveedores-del-embarque', id] as const,
  /** v13.503.0 — Costos vivos del embarque para un proveedor (cotejo de monto). */
  costosProveedor: (embarqueId?: string, proveedorId?: string | null) =>
    ['embarques', 'costos-proveedor', embarqueId, proveedorId] as const,
  /** v13.506.0 — Conceptos pendientes del proveedor en el embarque. */
  conceptosProveedorEmbarque: (embarqueId?: string, proveedorId?: string | null) =>
    ['embarques', 'conceptos-proveedor-embarque', embarqueId, proveedorId] as const,

  documentos: (id: string) => ['documentos_embarque', id] as const,
  notas: (id: string) => ['notas_embarque', id] as const,
  facturas: (id: string) => ['facturas', 'embarque', id] as const,
  eventos: (id: string) => ['eventos_embarque', id] as const,
  relacionados: (id: string, blMaster: string) => ['embarques', 'relacionados', id, blMaster] as const,
  /** Embarques generados desde una cotización (dueño: embarques). */
  byCotizacion: (cotizacionId: string) => ['embarques', 'cotizacion', cotizacionId] as const,
  // Detalle singular (distinto de `detail`, usado por hooks de cierre/pnl/seguros/proformas).
  // B-1: `single(id)` es el PREFIJO CANÓNICO del árbol singular
  // ['embarque', id, ...] (adminPendientes, cierre*, pnlFinanciero, tcContexto,
  // seguros, sinComision). El prefijo plural `all` (['embarques']) NO cubre
  // este árbol: toda mutación que afecte esas sub-queries debe invalidar su
  // key exacta o este prefijo — invalidar sólo `all` deja la pantalla obsoleta.
  singleRoot: ['embarque'] as const,
  single: (id?: string) => ['embarque', id] as const,
  bitacora: (embarqueId?: string, expediente?: string) =>
    ['embarques', 'bitacora', embarqueId, expediente] as const,
  actividad: (embarqueId?: string) => ['embarques', 'actividad', embarqueId] as const,
  adminPendientes: (embarqueId?: string) => ['embarque', embarqueId, 'admin-pendientes'] as const,
  cierreValidacion: (embarqueId?: string) => ['embarque', embarqueId, 'cierre-validacion'] as const,
  cierreLog: (embarqueId?: string) => ['embarque', embarqueId, 'cierre-log'] as const,
  contenedores: (embarqueId?: string) => ['embarque-contenedores', embarqueId] as const,
  contenedoresInfoMap: (ids: string[]) => ['embarque-contenedores-info-map', ids] as const,
  docsFaltantes: (embarqueId?: string, estadoDestino?: string | null) =>
    ['embarque_docs_faltantes', embarqueId, ...(estadoDestino === undefined ? [] : [estadoDestino])] as const,
  dependenciasFinancieras: (embarqueId?: string, scope: readonly unknown[] = []) =>
    ['embarques', 'dependencias-financieras', embarqueId, ...scope] as const,
  tarifaInfo: (embarqueId?: string, scope: readonly unknown[] = []) => ['embarques', 'tarifa-info', embarqueId, ...scope] as const,
  /** Columnas internas (sólo staff) leídas vía `embarques_interno_v`. */
  interno: (embarqueId?: string, scope: readonly unknown[] = []) => ['embarques', 'interno', embarqueId, ...scope] as const,
  alertasResumenRoot: ['embarques', 'alertas-conteos'] as const,
  alertasResumen: (organizationId: string | null) => ['embarques', 'alertas-conteos', organizationId] as const,
  garantias: (embarqueId?: string) => ['garantias-embarque', embarqueId] as const,
  pnlFinanciero: (embarqueId?: string) => ['embarque', embarqueId, 'pnl-financiero'] as const,
  /** v13.553.0 — Contexto DOF del tipo de cambio guardado en el embarque. */
  tcContexto: (embarqueId?: string) => ['embarque', embarqueId, 'tc-contexto'] as const,
  reconciliacion3cRoot: (embarqueId?: string) => ['embarques', 'reconciliacion3c', embarqueId] as const,
  reconciliacion3Columnas: (embarqueId?: string, umbrales?: unknown, scope: readonly unknown[] = []) =>
    ['embarques', 'reconciliacion3c', embarqueId, umbrales, ...scope] as const,
  reconciliacion: (embarqueId?: string) => ['embarques', 'reconciliacion', embarqueId] as const,
  seguros: (embarqueId?: string) => ['embarque', embarqueId, 'seguros'] as const,
  segurosFacturasElegibles: (embarqueId?: string, context: readonly unknown[] = []) =>
    ['embarque', embarqueId, 'seguros', 'facturas-elegibles', ...context] as const,
  sinComision: (embarqueId?: string) => ['embarque', embarqueId, 'sin-comision'] as const,
} as const;

export const trackingLinks = {
  all: ['tracking_links'] as const,
  byEmbarque: (embarqueId?: string) => ['tracking_links', embarqueId] as const,
} as const;

export const trackingPublico = (token: string) => ['tracking-public', token] as const;
