import type { FacturapiWebhookRemoto } from "../_shared/facturapiSdk.ts";

function registro(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function webhook(v: unknown): v is FacturapiWebhookRemoto {
  return registro(v) && typeof v.id === "string" && v.id.trim().length > 0
    && (v.url === undefined || typeof v.url === "string")
    && (v.status === undefined || typeof v.status === "string")
    && (v.events === undefined || (Array.isArray(v.events) && v.events.every(e => typeof e === "string")))
    && (v.enabled_events === undefined || (Array.isArray(v.enabled_events) && v.enabled_events.every(e => typeof e === "string")));
}

/** Distinguir una respuesta ilegible de un listado confirmado sin suscripciones. */
export function leerWebhooks(cuerpo: unknown): FacturapiWebhookRemoto[] {
  const datos = registro(cuerpo) ? cuerpo.data : cuerpo;
  if (!Array.isArray(datos) || !datos.every(webhook)) throw new Error("Listado de webhooks inválido");
  return datos;
}
