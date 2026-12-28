import { z } from "npm:zod@4.6.7";

const uuid = z.uuid();
const cuenta = uuid;
export const herramientasLote = [
  {
    name: "lc_revisar_lote_cobros",
    description: "Lista hasta 100 lotes por cuenta y fecha con enlace al auxiliar. Con lote, compara auxiliar, aplicaciones vigentes y bajas con cobros individuales. Si hay bloqueo, no prepares ni concilies. No modifica registros.",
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

// La URL se construye después de filtrar la respuesta OAuth. El enlace no
// contiene credenciales, revisión de propuesta ni parámetros de preparación.
export function enlacesLote(data: Record<string, unknown>, base: string) {
  const fecha = z.iso.date().safeParse(data.fecha);
  const banco = cuenta.safeParse(data.cuenta);
  if (!fecha.success || !banco.success) return data;
  const enlazar = (item: Record<string, unknown>) => {
    const lote = uuid.safeParse(item?.lote);
    if (!lote.success) return item;
    const url = new URL("/tesoreria/estado-cuenta", base);
    url.searchParams.set("cuenta", banco.data);
    url.searchParams.set("fecha", fecha.data);
    url.searchParams.set("lote", lote.data);
    url.searchParams.set("mes", fecha.data.slice(0, 7));
    return { ...item, url: url.href };
  };
  return Array.isArray(data.lotes) ? { ...data, lotes: data.lotes.map(enlazar) } : enlazar(data);
}
