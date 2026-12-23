import { environmentManager, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { esRegistro } from "@/lib/domain/registros";

function consultaCancelada(error: unknown): boolean {
  return esRegistro(error) && (error.code === "57014" || (esRegistro(error.cause) && error.cause.code === "57014"));
}

export function mensajeErrorListado(error: unknown): string {
  return consultaCancelada(error)
    ? "La consulta se canceló antes de terminar. Puedes reintentar o filtrar por cliente o estado para reducir los resultados."
    : "Revisa tu conexión e intenta de nuevo.";
}

export function opcionesListadoCotizaciones(client: QueryClient, queryKey: QueryKey) {
  const { retry, meta } = client.defaultQueryOptions({ queryKey });
  return {
    // El aviso con reintento vive en la tabla. QueryCache sigue reportando el fallo a Sentry.
    meta: { ...meta, silentError: true },
    retry(fallos: number, error: Error) {
      if (consultaCancelada(error)) return false;
      if (typeof retry === "function") return retry(fallos, error);
      if (typeof retry === "boolean") return retry;
      return fallos < (retry ?? (environmentManager.isServer() ? 0 : 3));
    },
  };
}
