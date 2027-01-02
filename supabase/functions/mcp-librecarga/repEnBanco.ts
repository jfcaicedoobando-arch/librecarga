import { z } from "npm:zod@4.6.7";
import { select } from "./campos.ts";

// La conciliación del extracto se sigue leyendo en estado y pendiente. Este
// dato sólo describe el uso fiscal del apunte, incluso sin un pago interno.
export const repAgrupado = z.union([
  z.object({ estado: z.literal("aplicado"), folio: z.string().regex(/^P[1-9]\d{0,15}$/) }),
  z.object({ estado: z.enum(["reservado", "emitido"]), folio: z.null() }),
]).nullish().transform(rep => rep ?? undefined);

// Sólo SQL acredita un reintegro. Un historial sin documentos también puede
// corresponder a otros movimientos o a aplicaciones que ya se revirtieron.
export const reintegroConciliado = z.literal(true).optional().catch(undefined);
export const usoApunte = { repAgrupado, reintegroConciliado };

export function conAgrupado(value: unknown, item: Record<string, unknown>) {
  const rep = repAgrupado.parse(select(value, ["repAgrupado"]).repAgrupado);
  return rep ? { ...item, repAgrupado: rep } : item;
}

export function conReintegro(value: unknown, item: Record<string, unknown>) {
  const conciliado = reintegroConciliado.parse(select(value, ["reintegroConciliado"]).reintegroConciliado);
  return conciliado ? { ...item, reintegroConciliado: true } : item;
}

export const usoReintegro = "reintegroConciliado=true identifica un reintegro ya vinculado. No requiere cobro ni REP.";
export const usoBanco = usoReintegro + " repAgrupado aplicado ya cubrió el cobro, aunque falte vincular el extracto. " +
  "Si está reservado o emitido, consulta el mismo apunte. No repitas el cobro ni el timbrado.";
