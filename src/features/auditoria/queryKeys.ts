const revisiones = ['auditoria', 'revisiones'] as const;
const embarques = ['auditoria', 'embarques'] as const;
const pendientesCountAll = [...revisiones, 'pendientes-count'] as const;

export const auditoria = {
  all: ['auditoria'] as const,
  revisiones,
  revisionesByOrg: (organizationId: string | null) =>
    [...revisiones, organizationId] as const,
  pendientesCountAll,
  pendientesCount: (organizationId: string | null) =>
    [...pendientesCountAll, organizationId] as const,
  embarques,
  embarquesByOrg: (organizationId: string | null) =>
    [...embarques, organizationId] as const,
  snapshots: (dias?: number, organizationId?: string | null) =>
    ['auditoria', 'snapshots', dias, organizationId ?? 'global'] as const,
  snapshotsAll: ['auditoria', 'snapshots'] as const,
  asignables: (organizationId?: string | null) =>
    ['auditoria', 'asignables', organizationId] as const,
  comentarios: (revisionId: string) =>
    ['auditoria', 'comentarios', revisionId] as const,
} as const;
