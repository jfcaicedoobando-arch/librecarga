import type { QueryKey } from "@tanstack/react-query";

// Ambas vistas conservan el prefijo de invalidación de su propio portal y usuario.
export const avisos = {
  conteo: (base: QueryKey) => [...base, "conteo"] as const,
  pagina: (base: QueryKey, pagina: number) => [...base, "pagina", pagina] as const,
};
