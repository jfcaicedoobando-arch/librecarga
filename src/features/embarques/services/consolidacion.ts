import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { fetchEmbarqueIdPorExpediente } from "./queries/detalle";

type ParExpedientes = { p_org: string; p_origen: string; p_destino: string };
type Contrato = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      embarque_consolidacion: { Args: { p_org: string; p_embarque: string }; Returns: Json };
      previsualizar_consolidacion_documental: { Args: ParExpedientes; Returns: Json };
      consolidar_embarques_documental: {
        Args: ParExpedientes & { p_revision: string; p_motivo: string };
        Returns: Json;
      };
    };
  };
};
const cliente = z.custom<SupabaseClient<Contrato>>(v => v === supabase && typeof supabase.rpc === "function");
const expediente = z.object({ id: z.uuid(), folio: z.string().min(1) });
const relacion = z.object({ origen: expediente, destino: expediente, modalidad: z.literal("documental").optional() });
const expedienteDocumental = expediente.extend({ master: z.string().nullable() });
const vistaDocumental = z.object({
  apto: z.boolean(),
  bloqueos: z.array(z.string()),
  revision: z.string().nullable(),
  origen: expedienteDocumental,
  destino: expedienteDocumental,
  house: z.string().nullable(),
  contenedor: z.string().nullable(),
  factura: z.string().nullable(),
  importe: z.number().nullable(),
  moneda: z.string().nullable(),
  consolidado: z.boolean(),
  costosOrigen: z.array(z.object({
    concepto: z.string(),
    proveedor: z.string().nullable(),
    moneda: z.string(),
    monto: z.number(),
  })).default([]),
});
export type VistaDocumental = z.infer<typeof vistaDocumental>;

export async function consultarConsolidacion(organizacion: string, embarque: string) {
  const { data, error } = await cliente.parse(supabase).rpc("embarque_consolidacion", {
    p_org: organizacion, p_embarque: embarque,
  });
  if (error) throw error;
  if (data === null) return null;
  const { origen, destino, modalidad } = relacion.parse(data);
  if (origen.id === destino.id || (origen.id !== embarque && destino.id !== embarque))
    throw new Error("La consolidación no corresponde al expediente.");
  const cancelado = origen.id === embarque;
  return { cancelado, relacionado: cancelado ? destino : origen, modalidad };
}

export async function previsualizarFusionDocumental(org: string, origen: string, folioDestino: string) {
  const destino = await fetchEmbarqueIdPorExpediente(folioDestino.trim().toUpperCase(), org);
  if (!destino || destino === origen) return null;
  const { data, error } = await cliente.parse(supabase).rpc("previsualizar_consolidacion_documental", {
    p_org: org, p_origen: origen, p_destino: destino,
  });
  if (error) throw error;
  const vista = vistaDocumental.parse(data);
  if (vista.origen.id !== origen || vista.destino.id !== destino) {
    throw new Error("La revisión corresponde a otro expediente.");
  }
  return vista;
}

export async function consolidarFusionDocumental(org: string, vista: VistaDocumental, motivo: string) {
  if (!vista.apto || !vista.revision) throw new Error("Revisa los expedientes antes de fusionar.");
  const { data, error } = await cliente.parse(supabase).rpc("consolidar_embarques_documental", {
    p_org: org, p_origen: vista.origen.id, p_destino: vista.destino.id, p_revision: vista.revision, p_motivo: motivo,
  });
  if (error) throw error;
  const resultado = relacion.parse(data);
  if (resultado.modalidad !== "documental" || resultado.origen.id !== vista.origen.id ||
      resultado.destino.id !== vista.destino.id) {
    throw new Error("El resultado corresponde a otro expediente.");
  }
  return resultado;
}
