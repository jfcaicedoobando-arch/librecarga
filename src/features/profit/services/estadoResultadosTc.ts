import { supabase } from "@/integrations/supabase/client";
import { tcConfiable } from "@/lib/financial/convertir";
import { unwrapOr } from "@/lib/supabase/response";
import type { EmbarqueER } from "../domain/estadoResultados";
import type { ReferenciaDofER } from "../domain/valuacion";

interface TcFallback { usd: number | null; eur: number | null }
export interface PublicacionDof extends TcFallback { fecha: string; publicacionUsd?: string | null }
export type ResolverTc = (fecha: string, moneda: string, documental: number | null, embarque?: EmbarqueER) => TcFallback;

const CAMPOS = "fecha, usd_mxn, eur_mxn, origen, fecha_publicacion_usd";
const tasaValida = (tc: number | null): tc is number => tcConfiable(tc) !== null;

/** Arrastre por divisa: una fila de USD puede carecer de EUR. */
function anteriorAlPeriodo(desde: string, columna: "usd_mxn" | "eur_mxn") {
  return unwrapOr(supabase.from("tipos_cambio_dof").select(CAMPOS)
    .lt("fecha", desde).gt(columna, 1).order("fecha", { ascending: false }).limit(1), []);
}

/** Máximo 366 días del periodo y un antecedente por moneda. */
export async function cargarDofDelPeriodo(desde: string, hasta: string): Promise<PublicacionDof[]> {
  const [periodo, usd, eur] = await Promise.all([
    unwrapOr(supabase.from("tipos_cambio_dof").select(CAMPOS)
      .gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false }), []),
    anteriorAlPeriodo(desde, "usd_mxn"), anteriorAlPeriodo(desde, "eur_mxn"),
  ]);
  const porFecha = new Map<string, PublicacionDof>();
  for (const fila of [...periodo, ...usd, ...eur]) {
    porFecha.set(fila.fecha, {
      fecha: fila.fecha, usd: fila.usd_mxn, eur: fila.eur_mxn,
      // Una captura manual puede reemplazar el USD de una fila que nació en el cron.
      publicacionUsd: fila.origen === "manual" ? null : fila.fecha_publicacion_usd,
    });
  }
  return [...porFecha.values()];
}

export function resolverTcHistorico(publicaciones: PublicacionDof[], referencias = new Map<string, ReferenciaDofER>()): ResolverTc {
  const porFecha = [...publicaciones].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return (fecha, moneda, documental, embarque) => {
    const divisa = moneda.toUpperCase();
    const tipos = { usd: embarque?.tipo_cambio_usd ?? null, eur: embarque?.tipo_cambio_eur ?? null };
    if (divisa !== "USD" && divisa !== "EUR") return tipos;
    const clave = divisa === "USD" ? "usd" : "eur";
    if (tasaValida(documental)) tipos[clave] = documental;
    if (tasaValida(tipos[clave])) return tipos;
    const vigente = porFecha.find((fila) => fila.fecha <= fecha && tasaValida(fila[clave]));
    tipos[clave] = vigente?.[clave] ?? null;
    if (vigente) {
      referencias.set(divisa + ":" + vigente.fecha, {
        moneda: divisa, fecha_registro: vigente.fecha,
        fecha_publicacion: divisa === "USD" ? vigente.publicacionUsd ?? null : null,
      });
    }
    return tipos;
  };
}
