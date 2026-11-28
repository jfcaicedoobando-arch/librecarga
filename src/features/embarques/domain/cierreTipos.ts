export type ReglaCierre =
  | "cxc_sin_pendientes"
  | "cxp_sin_pendientes"
  | "documentos_completos"
  | "pnl_margen_minimo"
  | "comision_calculada";

export interface CierreCheck {
  regla: ReglaCierre;
  ok: boolean;
  detalle?: Record<string, unknown>;
}

export interface CierreValidacion {
  puede_cerrar: boolean;
  estatus_actual?: string;
  cerrado?: boolean;
  checks: CierreCheck[];
  error?: string;
}

export interface CierreLogEntry {
  id: string;
  embarque_id: string;
  accion: "cerrar" | "cerrar_forzado" | "cerrar_automatico" | "reabrir";
  usuario_id: string | null;
  usuario_email?: string | null;
  motivo: string | null;
  snapshot: Record<string, unknown> | null;
  created_at: string;
  organization_id?: string | null;
  origen?: "log" | "bitacora";
}
