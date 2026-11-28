import { fetchEmisorEmpresa } from "@/features/configuracion/services";
import { slugifyOrg } from "@/lib/filenames";

/** Devuelve el slug del emisor configurado. */
export async function getOrgFilenameSlug(): Promise<string> {
  try {
    const emisor = await fetchEmisorEmpresa();
    return slugifyOrg(emisor.razonSocial);
  } catch {
    return "org";
  }
}

/** Devuelve `{Org}_{name}`. Usar directamente como argumento de `descargarPdf`. */
export async function withOrgPrefix(name: string): Promise<string> {
  const slug = await getOrgFilenameSlug();
  return `${slug}_${name}`;
}
