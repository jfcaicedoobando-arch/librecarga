import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

export interface Integration {
  org: string;
  name: string;
  rfc: string;
  revision: number;
  state: "active" | "paused" | "revoked" | "connecting";
  suspended: boolean;
  remoteSuspended: boolean;
  queued: number;
  failed: number;
  retryable: number;
  pending: number | null;
  blocked: number | null;
  rejected: number | null;
  lastAttemptAt: string | null;
  lastContactAt: string | null;
  lastSuccessAt: string | null;
  errorCode: string | null;
  alerts: AlertCode[];
}

export const alerts = {
  no_contact: "Sin contacto en los últimos 15 minutos",
  delivery_failed: "Hay envíos fallidos",
  rfc_changed: "El RFC cambió o no está disponible",
};
type AlertCode = keyof typeof alerts;

interface Directory {
  rows: Integration[];
  total: number;
  summary: {
    linked: number;
    active: number;
    paused: number;
    suspended: number;
    errors: number;
    queued: number;
    lastSuccessAt: string | null;
  };
}
export type Command = "adminSuspend" | "adminResume" | "adminRetry" | "adminDiagnose";
interface Detail {
  item: Integration | null;
  history: Array<{ at: string; actor: string; reason: string; action: Command; retried: number }>;
  alerts: Array<{ openedAt: string; resolvedAt: string | null; code: AlertCode }>;
}

interface AdminAction {
  action: Command;
  org: string;
  revision: number;
  requestId: string;
  reason: string;
}

async function call<T>(body: object): Promise<T> {
  const scope = captureAuthOperationScope();
  const { data, error } = await supabase.functions.invoke<T>("librepaq-sync", { body });
  scope.assertCurrent();
  if (error || !data) {
    const status = error?.context instanceof Response ? error.context.status : undefined;
    if (status === 403) throw new Error("Se requiere acceso de superadministración.");
    if (status === 409) throw new Error("El estado cambió. Revisa la integración antes de volver a intentarlo.");
    throw new Error("No se pudo completar la solicitud. Actualiza el estado antes de reintentar.");
  }
  return data;
}

export const loadIntegrations = (search: string, filter: string, page: number) =>
  call<Directory>({ action: "adminList", search, filter, page });
export const loadIntegration = (org: string) => call<Detail>({ action: "adminDetail", org });
export const controlIntegration = (body: AdminAction) =>
  call<{ ok: boolean; retried: number; diagnosis?: string; duplicate?: boolean }>(body);
