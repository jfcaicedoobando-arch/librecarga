import { supabase } from "@/integrations/supabase/client";
import { claveImport, enTrozos, separarDuplicados } from "@/lib/csv/dedupeImportLote";
import { getErrorMessage } from "@/lib/errors";
import { normalizarRazonSocial } from "@/lib/text/razonSocial";
import { esRfcGenerico, normalizarRfc } from "@/lib/validation/rfcMx";

type Tabla = "clientes" | "proveedores";
interface Contraparte {
  nombre: string;
  rfc?: string | null;
  organization_id?: string | null;
}

function clave({ nombre, rfc }: Contraparte): string {
  return claveImport(nombre, esRfcGenerico(rfc) ? null : rfc);
}

async function clavesExistentes(tabla: Tabla, filas: Contraparte[], org: string) {
  const claves = new Set<string>();
  const rfcs = filas.map((fila) => normalizarRfc(fila.rfc)).filter((r) => r !== "" && !esRfcGenerico(r));
  const nombres = filas.map((fila) => fila.nombre);
  for (const campo of ["rfc", "nombre"] as const) {
    const valores = campo === "rfc" ? rfcs : nombres;
    for (const trozo of enTrozos([...new Set(valores)])) {
      const consulta = supabase.from(tabla).select("nombre, rfc").is("deleted_at", null);
      const acotada = org ? consulta.eq("organization_id", org) : consulta;
      const { data, error } = await acotada.in(campo, trozo);
      if (error) throw new Error(getErrorMessage(error));
      for (const fila of data ?? []) {
        claves.add(clave(fila));
        // Un nombre ya registrado bloquea también una fila sin RFC propio.
        if (campo === "nombre") claves.add(claveImport(fila.nombre, null));
      }
    }
  }
  return claves;
}

/** Comprueba todos los grupos antes de escribir. Conserva el orden de la primera aparición de cada organización. */
export async function prepararImportacion<T extends Contraparte>(tabla: Tabla, filas: T[]) {
  const porOrg = new Map<string, T[]>();
  for (const fila of filas) {
    const org = fila.organization_id ?? "";
    const grupo = porOrg.get(org) ?? [];
    grupo.push({ ...fila, nombre: normalizarRazonSocial(fila.nombre) });
    porOrg.set(org, grupo);
  }

  const unicos: T[] = [];
  let omitidos = 0;
  for (const [org, grupo] of porOrg) {
    const existentes = await clavesExistentes(tabla, grupo, org);
    const res = separarDuplicados(grupo, clave, existentes);
    unicos.push(...res.unicos);
    omitidos += res.omitidos.length;
  }
  return { unicos, omitidos };
}
