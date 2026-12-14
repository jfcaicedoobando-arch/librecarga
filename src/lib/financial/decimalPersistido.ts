import { z } from "zod";

// Los snapshots históricos pueden traer los decimales de PostgreSQL como texto.
// Evitamos convertir valores booleanos, arreglos y texto arbitrario en dinero.
export const decimalPersistido = z.union([z.number(), z.string().trim().regex(/^[+-]?(?:\d+\.?\d*|\.\d+)$/)])
  .transform(Number).pipe(z.number().finite());
