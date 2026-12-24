import { callAiGateway } from "../_shared/aiGateway.ts";
import type { AuthContext } from "../_shared/auth.ts";
import type { Logger } from "../_shared/logger.ts";
import { errorResponse, jsonResponse } from "../_shared/response.ts";
import { esUuid } from "../_shared/uuid.ts";
import { contarPaginas, interpretarRespuesta, solicitudIa } from "./extraccion.ts";
import { sellarLectura } from "./sellarLectura.ts";

type Params = {
  org: string;
  body: unknown;
  auth: AuthContext;
  log: Logger;
  apiKey: string | undefined;
  cors: Record<string, string>;
  gateway?: typeof callAiGateway;
};

function destino(body: unknown) {
  if (typeof body !== "object" || !body || !("cuenta" in body) || !("id" in body)) return null;
  const { cuenta, id } = body;
  if (Object.keys(body).length !== 2 || !esUuid(cuenta) || !esUuid(id)) return null;
  return { cuenta, id };
}

async function verificarCuota(auth: AuthContext, org: string) {
  for (const [key, max] of [["user:" + auth.userId, 60], ["org:" + org, 120]] as const) {
    const { data, error } = await auth.adminClient.rpc("check_ratelimit", {
      p_key: "parse-bank-statement:" + key, p_window_seconds: 3600, p_max: max,
    });
    if (error || typeof data?.ok !== "boolean") return 503;
    if (!data.ok) return 429;
  }
  return 200;
}

async function leerOriginal(auth: AuthContext, org: string, cuenta: string, id: string) {
  // Además del control de RLS, enlazar la organización de la cuota con la cuenta solicitada.
  const acceso = await auth.anonClient.from("cuentas_bancarias").select("id")
    .eq("organization_id", org).eq("id", cuenta).is("deleted_at", null).maybeSingle();
  if (acceso.error || acceso.data?.id !== cuenta) return { status: 403 } as const;
  const cuota = await verificarCuota(auth, org);
  if (cuota !== 200) return { status: cuota } as const;
  // El RPC vuelve a exigir piloto, membresía financiera y propiedad del documento bajo el JWT.
  const { data, error } = await auth.anonClient.rpc("banco_estado_pdf", {
    p_cuenta: cuenta, p_accion: "extraer", p_datos: { id },
  });
  if (error || typeof data?.base64 !== "string") return { status: 403 } as const;
  return { status: 200, base64: data.base64 as string } as const;
}

export async function procesarEstado({ org, body, auth, log, apiKey, cors, gateway = callAiGateway }: Params) {
  const ids = destino(body);
  if (!ids || !esUuid(org)) return errorResponse("Destino inválido", 400, cors);
  if (!apiKey) return errorResponse("Lectura temporalmente no disponible", 503, cors);
  const original = await leerOriginal(auth, org, ids.cuenta, ids.id);
  if (original.status !== 200) return errorResponse("Lectura no disponible", original.status, cors);
  const pages = await contarPaginas(original.base64);
  if (!pages) return errorResponse("No se pudo abrir el PDF", 422, cors);
  let res: Response;
  try {
    res = await gateway({ apiKey, payload: solicitudIa(original.base64), timeoutMs: 90000, log });
  } catch (error) {
    const status = error instanceof Error && error.name === "AbortError" ? 504 : 503;
    return errorResponse("Lectura temporalmente no disponible", status, cors);
  }
  if (!res.ok) return errorResponse("Falló la lectura", [402, 429, 504].includes(res.status) ? res.status : 502, cors);
  const respuesta = await res.json().catch(() => null);
  const lectura = interpretarRespuesta(respuesta, pages);
  if (!lectura) return errorResponse("Lectura incompleta", 502, cors);
  // El gateway rechaza modelos inesperados. Una respuesta válida puede no identificar el modelo.
  // Solo comunicar si existe ese dato en el sobre, nunca un valor inferido de la solicitud.
  const reportado = typeof respuesta?.model === "string" && respuesta.model.length > 0;
  const fuente = await sellarLectura(auth, { org, ...ids }, original.base64, lectura, reportado);
  return fuente ? jsonResponse(fuente, 200, cors) : errorResponse("Lectura sin comprobar", 503, cors);
}
