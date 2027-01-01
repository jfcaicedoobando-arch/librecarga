import { z } from "npm:zod@4.6.7";

// La conciliación del extracto se sigue leyendo en estado y pendiente. Este
// dato sólo describe el uso fiscal del apunte, incluso sin un pago interno.
export const repAgrupado = z.union([
  z.object({ estado: z.literal("aplicado"), folio: z.string().regex(/^P[1-9]\d{0,15}$/) }),
  z.object({ estado: z.enum(["reservado", "emitido"]), folio: z.null() }),
]).nullish().transform(rep => rep ?? undefined);

export const usoRep = "repAgrupado aplicado ya cubrió el cobro, aunque falte vincular el extracto. " +
  "Si está reservado o emitido, consulta el mismo apunte. No repitas el cobro ni el timbrado.";
