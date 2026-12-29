import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

// Lovable empaqueta únicamente la función solicitada y _shared. La resolución
// de Deno en el checkout completo también vería funciones hermanas ausentes en Cloud.
async function revisar(entrada: URL, carpeta: string, visitados: Set<string>) {
  if (visitados.has(entrada.href)) return;
  const compartida = new URL("../_shared/", import.meta.url).href;
  assert(entrada.href.startsWith(carpeta) || entrada.href.startsWith(compartida),
    "El paquete de " + carpeta + " no incluye " + entrada.href);
  visitados.add(entrada.href);
  const codigo = await Deno.readTextFile(entrada);
  for (const [, ruta] of codigo.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'](\.\.?\/[^"']+)["']/g)) {
    await revisar(new URL(ruta, entrada), carpeta, visitados);
  }
}

for (const funcion of ["facturapi-cancelar-rep", "facturapi-emitir-rep", "facturapi-cancelar", "mcp-librecarga"]) {
  Deno.test("Paquete aislado · " + funcion, async () => {
    const carpeta = new URL("../" + funcion + "/", import.meta.url);
    const visitados = new Set<string>();
    await revisar(new URL("index.ts", carpeta), carpeta.href, visitados);
    const usa = (nombre: string) => visitados.has(new URL("../_shared/" + nombre, import.meta.url).href);
    assertEquals(usa("documentoSustituto.ts"), ["facturapi-cancelar-rep", "mcp-librecarga"].includes(funcion));
    assertEquals(usa("sustitucionRep/sustitucion.ts"), ["facturapi-cancelar-rep", "mcp-librecarga"].includes(funcion));
    assertEquals(usa("vigenciaRep.ts"), ["facturapi-cancelar-rep", "mcp-librecarga"].includes(funcion));
    assertEquals(usa("importeRep.ts"), funcion !== "facturapi-cancelar");
    assertEquals(usa("descargarAcuse.ts"), ["facturapi-cancelar", "facturapi-cancelar-rep", "mcp-librecarga"].includes(funcion));
  });
}
