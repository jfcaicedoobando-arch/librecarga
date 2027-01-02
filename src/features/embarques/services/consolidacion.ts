import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { fetchEmbarqueIdPorExpediente } from "./queries/detalle";

type ParExpedientes = { p_org: string; p_origen: string; p_destino: string };
const asignacionCosto = z.object({ origen: z.uuid(), destino: z.uuid().nullable() });
export type AsignacionCosto = z.infer<typeof asignacionCosto>;
type Contrato = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      embarque_consolidacion: { Args: { p_org: string; p_embarque: string }; Returns: Json };
      previsualizar_consolidacion_documental: { Args: ParExpedientes; Returns: Json };
      consolidar_embarques_documental: {
        Args: ParExpedientes & { p_revision: string; p_motivo: string };
        Returns: Json;
      };
      previsualizar_consolidacion_complementaria: {
        Args: ParExpedientes & { p_costos: AsignacionCosto[] };
        Returns: Json;
      };
      consolidar_embarques_complementaria: {
        Args: ParExpedientes & { p_costos: AsignacionCosto[]; p_revision: string; p_motivo: string };
        Returns: Json;
      };
    };
  };
};
const cliente = z.custom<SupabaseClient<Contrato>>(v => v === supabase && typeof supabase.rpc === "function");
const expediente = z.object({ id: z.uuid(), folio: z.string().min(1) });
const relacion = z.object({
  origen: expediente,
  destino: expediente,
  modalidad: z.enum(["documental", "complementaria"]).optional(),
});
const expedienteDocumental = expediente.extend({ master: z.string().nullable() });
const costo = z.object({
  concepto: z.string(),
  proveedor: z.string().nullable(),
  moneda: z.string(),
  monto: z.number(),
});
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
  modalidad: z.literal("documental").optional(),
  costosOrigen: z.array(costo).default([]),
});
export type VistaDocumental = z.infer<typeof vistaDocumental>;

const vistaComplementaria = vistaDocumental.extend({
  modalidad: z.literal("complementaria"),
  costosOrigen: z.array(costo.extend({
    id: z.uuid(),
    factura: z.string().nullable(),
    facturaId: z.uuid().nullable(),
    ajuste: z.boolean(),
    asignaciones: z.number().int().nonnegative(),
  })),
  costosDestino: z.array(costo.extend({ id: z.uuid() })),
  costos: z.array(asignacionCosto),
});
export type VistaComplementaria = z.infer<typeof vistaComplementaria>;

const acuseComplementario = relacion.extend({
  modalidad: z.literal("complementaria"),
  costos: z.array(asignacionCosto),
});

function mapaUnico(costos: AsignacionCosto[]) {
  const destinos = costos.flatMap(costo => costo.destino === null ? [] : [costo.destino]);
  return new Set(costos.map(costo => costo.origen)).size === costos.length &&
    new Set(destinos).size === destinos.length;
}

function mismoMapa(a: AsignacionCosto[], b: AsignacionCosto[]) {
  const esperado = new Map(a.map(costo => [costo.origen, costo.destino]));
  return a.length === b.length && mapaUnico(a) && mapaUnico(b) &&
    b.every(costo => esperado.get(costo.origen) === costo.destino);
}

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

export async function previsualizarFusionComplementaria(
  org: string, origen: string, folioDestino: string, costos: AsignacionCosto[],
) {
  const destino = await fetchEmbarqueIdPorExpediente(folioDestino.trim().toUpperCase(), org);
  if (!destino || destino === origen) return null;
  const { data, error } = await cliente.parse(supabase).rpc("previsualizar_consolidacion_complementaria", {
    p_org: org, p_origen: origen, p_destino: destino, p_costos: costos,
  });
  if (error) throw error;
  const vista = vistaComplementaria.parse(data);
  if (vista.origen.id !== origen || vista.destino.id !== destino) {
    throw new Error("La revisión corresponde a otro expediente.");
  }
  if (vista.apto && !vista.consolidado && !mismoMapa(costos, vista.costos)) {
    throw new Error("La revisión de costos difiere de la selección.");
  }
  return vista;
}

export async function consolidarFusionComplementaria(org: string, vista: VistaComplementaria, motivo: string) {
  if (!vista.apto || !vista.revision || vista.consolidado || vista.costos.length === 0 ||
      !mapaUnico(vista.costos)) {
    throw new Error("Revisa cada compra antes de confirmar la fusión.");
  }
  const { data, error } = await cliente.parse(supabase).rpc("consolidar_embarques_complementaria", {
    p_org: org, p_origen: vista.origen.id, p_destino: vista.destino.id,
    p_costos: vista.costos, p_revision: vista.revision, p_motivo: motivo,
  });
  if (error) throw error;
  const acuse = acuseComplementario.parse(data);
  if (acuse.origen.id !== vista.origen.id || acuse.destino.id !== vista.destino.id ||
      !mismoMapa(vista.costos, acuse.costos)) {
    throw new Error("El resultado corresponde a otra revisión de la fusión.");
  }
  return acuse;
}
