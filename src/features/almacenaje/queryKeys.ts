export const almacenajeKeys = {
  all: ["almacenaje"] as const,
  proveedores: (organizationId: string | null) => ["almacenaje", "proveedores", organizationId] as const,
  servicios: () => ["almacenaje", "servicios"] as const,
  servicio: (id: string | null) => ["almacenaje", "servicio", id] as const,
  porEmbarque: (id: string) => ["almacenaje", "embarque", id] as const,
  cargos: (id: string) => ["almacenaje", "cargos", id] as const,
  portal: () => ["almacenaje", "portal"] as const,
  portalDetalle: (id: string) => ["almacenaje", "portal", id] as const,
};
