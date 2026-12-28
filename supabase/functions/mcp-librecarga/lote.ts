import { z } from "npm:zod@4.6.7";

const uuid = z.uuid();
const cuenta = uuid;
export const herramientasLote = [
  {
    name: "lc_revisar_lote_cobros",
    description: "Lista hasta 100 lotes de una cuenta y fecha. Con lote, compara auxiliar, aplicaciones vigentes y bajas con cobros individuales. Si hay bloqueo, no prepares ni concilies. No modifica registros.",
    schema: z.strictObject({ cuenta, fecha: z.iso.date(), lote: uuid.optional() }),
    action: "consultar",
    view: "lote_cobro",
  },
  {
    name: "lc_preparar_correccion_lote",
    description: "Prepara la corrección del auxiliar para un lote con reemplazos únicos. Copia la revisión de lc_revisar_lote_cobros. Reutiliza clave solo para el mismo intento. Una persona decide en LibreCarga. Consulta el acuse con lc_estado. No altera pagos, REP ni conciliaciones.",
    schema: z.strictObject({
      cuenta, fecha: z.iso.date(), lote: uuid, clave: uuid, revision: z.string().regex(/^[0-9a-f]{64}$/),
      motivo: z.string().trim().min(10).max(400),
    }),
    action: "preparar",
    proposalAction: "corregir_lote",
  },
] as const;
