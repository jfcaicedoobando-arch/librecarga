import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { toDbJson } from "@/lib/supabase/cast";

type Contract = Database & {
  public: { Functions: {
    embarque_terminacion: { Args: { p_org: string; p_embarque: string; p_datos?: Json }; Returns: Json };
    embarque_margen_servicio: { Args: { p_org: string; p_mes: string; p_pagina: number }; Returns: Json };
  } };
};
const cliente = z.custom<SupabaseClient<Contract>>(valor => valor === supabase && typeof supabase.rpc === "function");
const id = z.uuid();
const fecha = z.iso.date();
const importe = z.number().nullable();
const expediente = z.object({ id, expediente: z.string() });
const version = z.object({
  id, embarque_id: id, revision: z.int().positive(), fecha, documento: z.string(), documento_id: id,
  alcance: z.string(), motivo: z.string(), autor: id, registrado: z.string(),
});
const registro = z.object({ vigente: z.boolean(), historial: version.array() });
const fila = expediente.extend({
  fecha, documento: z.string(), alcance: z.string(), revision: z.int().positive(),
  estado: z.enum(["completo", "soporte", "sin_factura", "incompleto"]),
  venta: importe, costo: importe, utilidad: importe,
  facturacion: fecha.array(), cobros: fecha.array(), banco: fecha.array(), rep: fecha.array(),
});
const reporte = z.object({
  pendientes: z.object({ cantidad: z.int().nonnegative(), filas: expediente.array() }),
  filas: fila.array(), utilidad: importe, margen: importe,
});

export type ContextoServicio = { org: string; persona: string; rol: string };
export type RegistroServicio = z.infer<typeof registro>;
export type MargenMes = z.infer<typeof reporte>;
export type RegistrarServicio = {
  revision: number; fecha: string; documento: string; alcance: string; motivo: string; solicitud: string;
};

function mensaje(codigo: string) {
  switch (codigo) {
    case "LC_SERVICIO_CAMBIO": return "Otra persona actualizó este registro. Actualiza y revisa la última versión.";
    case "LC_SERVICIO_SOPORTE": return "El archivo no está disponible. Vuelve a revisar los documentos del embarque.";
    case "LC_SERVICIO_DATOS": return "Revisa la fecha y completa el servicio y el motivo.";
    default: return "Verifica el estado del embarque, tu empresa y tus permisos.";
  }
}

export async function terminacionServicio(org: string, embarque: string, datos?: RegistrarServicio) {
  const { data, error } = await cliente.parse(supabase).rpc("embarque_terminacion", {
    p_org: org, p_embarque: embarque, ...(datos && { p_datos: toDbJson(datos) }),
  });
  if (error) throw new Error(mensaje(error.message));
  const respuesta = registro.parse(data);
  if (respuesta.historial.some(v => v.embarque_id !== embarque)) throw new Error("Revisa el expediente seleccionado.");
  return respuesta;
}

export async function margenServicio(org: string, mes: string, pagina: number) {
  const { data, error } = await cliente.parse(supabase).rpc("embarque_margen_servicio", {
    p_org: org, p_mes: fecha.parse(mes + "-01"), p_pagina: pagina,
  });
  if (error) throw new Error(mensaje(error.message));
  return reporte.parse(data);
}
