export const broker = {
  all: ["broker"] as const,
  empresas: (pagina: number) => ["broker", "mis-empresas", pagina] as const,
  organizaciones: ["broker", "orgs"] as const,
  buscar: (brokerId: string | null, texto: string) => ["broker", "buscar", brokerId, texto] as const,
  solicitudes: (pagina: number) => ["broker", "solicitudes", pagina] as const,
  comisiones: (pagina: number) => ["broker", "comisiones", pagina] as const,
} as const;
