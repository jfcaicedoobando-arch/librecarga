import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const importe = z.string().regex(/^\d+(?:\.\d+)?$/);
const vista = z.object({
  factura: z.guid(), folio: z.string(), nota: z.guid(), folioNota: z.string(),
  moneda: z.string().regex(/^[A-Z]{3}$/), revision: z.string().regex(/^[a-f0-9]{64}$/),
  estado: z.enum(["disponible", "vinculada", "bloqueada"]),
  bloqueos: z.array(z.string()), acuse: z.guid().nullable(),
  renglones: z.array(z.object({
    renglon: z.number().int().positive(), descripcion: z.string(), clave: z.string().nullable(),
    base: importe, concepto: z.guid().nullable(), descripcionFactura: z.string().nullable(),
    expediente: z.string().nullable(), baseFactura: importe.nullable(), vinculado: z.boolean(),
  })),
});

export type VistaVinculosNC = z.infer<typeof vista>;
export class AccesoVinculosDenegado extends Error {}
export class RevisionVinculosVencida extends Error {}

function comprobar(datos: unknown, factura: string, nota: string) {
  const v = vista.parse(datos);
  if (v.factura !== factura || v.nota !== nota) throw new Error("Los documentos no coinciden.");
  if (v.estado === "bloqueada") return v;
  if (v.bloqueos.length || !v.renglones.length || v.renglones.some(r =>
    !r.concepto || !r.expediente || !r.descripcionFactura || !r.baseFactura)
    || (v.estado === "vinculada") !== v.renglones.every(r => r.vinculado)) {
    throw new Error("No se pudo verificar la aplicación completa.");
  }
  return v;
}

function comprobarError(error: { code: string; message: string } | null) {
  if (!error) return;
  if (error.code === "42501" || error.message === "MCP_ACCESO") throw new AccesoVinculosDenegado();
  if (["MCP_VERSION", "MCP_BLOQUEO"].includes(error.message)) throw new RevisionVinculosVencida();
  throw error;
}

export async function revisarVinculosNC(factura: string, nota: string) {
  const { data, error } = await supabase.rpc("revisar_vinculos_nc", { p_factura: factura, p_nota: nota });
  comprobarError(error);
  return comprobar(data, factura, nota);
}

export async function confirmarVinculosNC(v: VistaVinculosNC, motivo: string) {
  const { data, error } = await supabase.rpc("confirmar_vinculos_nc", {
    p_factura: v.factura, p_nota: v.nota, p_revision: v.revision, p_motivo: motivo.trim(),
  });
  comprobarError(error);
  const resultado = comprobar(data, v.factura, v.nota);
  if (resultado.estado !== "vinculada" || !resultado.acuse) throw new Error("Falta el acuse.");
  return resultado;
}
