import { leerWebhooks } from "./respuesta.ts";

Deno.test("Acepta listas y páginas del proveedor, incluida la lista vacía", () => {
  const fila = { id: "abc", events: ["invoice.created"] };
  if (leerWebhooks({ data: [] }).length || leerWebhooks([fila])[0] !== fila
    || leerWebhooks({ data: [fila] })[0] !== fila) throw new Error("Respuesta válida rechazada");
});

Deno.test("No confunde un listado parcial o malformado con la ausencia de webhooks", () => {
  for (const cuerpo of [null, {}, { data: false }, [{ id: "ok" }, null], [{ id: "x", events: [1] }]]) {
    let rechazo = false;
    try {
      leerWebhooks(cuerpo);
    } catch {
      rechazo = true;
    }
    if (!rechazo) throw new Error("Listado inválido aceptado");
  }
});
