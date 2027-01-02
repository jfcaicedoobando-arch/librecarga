import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { conAuditoriaPdf, identificadoresTransporte } from "./auditoriaPdf.ts";

const embarque = "20000000-1111-4111-8111-111111111111";
const documento = "30000000-1111-4111-8111-111111111111";
const consulta = { nombre: "lc_revisar_documentos_embarque", filtros: { embarque, documento } };

Deno.test("distingue la orden del BL y conserva la página del contenedor", () => {
  assertEquals(identificadoresTransporte("B/L No. 031G527235 S/O No: WHL090G527235 CAAU 8525951", 2), [
    { campo: "bl", valor: "031G527235", pagina: 2 },
    { campo: "orden", valor: "WHL090G527235", pagina: 2 },
    { campo: "contenedor", valor: "CAAU8525951", pagina: 2 },
  ]);
});

Deno.test("la salida parcial extiende la comparación sin devolver la ruta", async () => {
  const path = `embarques/${embarque}/${documento}/0123456789ab-527235.pdf`;
  const invoke = conAuditoriaPdf(
    async () => ({ data: { total: 0, archivoInterno: { id: documento, path, tamano: "1234" } } }),
    async ruta => {
      assertEquals(ruta, path);
      return null;
    },
  );
  assertEquals(await invoke("huella", "lectura", consulta), {
    data: { total: 0, extraccion: { documento, estado: "no_disponible", coincidencias: [] } },
  });
});

Deno.test("impide descargar una ruta que no pertenece al embarque consultado", async () => {
  const path = `embarques/${documento}/${documento}/0123456789ab-527235.pdf`;
  const invoke = conAuditoriaPdf(
    async () => ({ data: { archivoInterno: { id: documento, path, tamano: "1234" } } }),
    () => { throw new Error("La descarga no está autorizada"); },
  );
  assertEquals(await invoke("huella", "lectura", consulta), { data: null, error: "MCP_DATOS" });
});
