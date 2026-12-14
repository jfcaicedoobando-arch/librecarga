/**
 * Tipos compartidos del dominio Oportunidades. Vive en `types/` para poder
 * ser consumido tanto por `services/` (I/O) como por `domain/` (puro) sin
 * crear ciclos ni violar la regla `domain → services` prohibida.
 */
import type { Database } from "@/integrations/supabase/types";
import type { Moneda } from "@/types/db";

export type CrmOportunidadRow = Pick<Database["public"]["Tables"]["crm_oportunidades"]["Row"],
   | "id" | "nombre" | "cliente_id" | "cliente_nombre" | "lead_id" | "vendedor_id" | "vendedor_email"
   | "etapa_id" | "monto_estimado" | "valor_real" | "moneda" | "probabilidad" | "fecha_estimada_cierre"
   | "fecha_cierre_real" | "motivo_perdida_id" | "modo" | "tipo_carga" | "origen" | "destino"
   | "puerto_origen_id" | "puerto_destino_id" | "notas" | "monto_meta" | "fecha_meta_cierre"
   | "compromiso_nota" | "margen_pct" | "margen_autorizado_por" | "margen_autorizado_at"
   | "riesgos_objeciones" | "cotizacion_ganadora_id" | "embarque_ganador_id" | "created_at" | "updated_at"
> & {
  /** Sólo lectura: nombre del broker de la empresa, no una asignación editable. */
  vendedor_externo?: string | null;
};
// Ola 19 · paso 5: alias central, no se redeclara la unión.
export type { Moneda };

export type OportunidadInput = {
  nombre: string;
  /** Sólo alta: se persiste en crm_oportunidad_empresa, no en la oportunidad. */
  empresa_id?: string | null;
  cliente_id?: string | null;
  cliente_nombre?: string;
  lead_id?: string | null;
  etapa_id: string;
  monto_estimado?: number;
  moneda?: Moneda;
  probabilidad?: number;
  // B-034: cierre real de la oportunidad (etapa tipo "ganada").
  valor_real?: number | null;
  fecha_cierre_real?: string | null;
  fecha_estimada_cierre?: string | null;
  modo?: string;
  tipo_carga?: string;
  origen?: string;
  destino?: string;
  /** Etapa 4 · identidad canónica del puerto (sólo Marítimo; `null` si no aplica). */
  puerto_origen_id?: string | null;
  puerto_destino_id?: string | null;
  notas?: string;
  vendedor_id?: string | null;
  vendedor_email?: string;
  // Ola CRM: metas comerciales por oportunidad.
  monto_meta?: number | null;
  fecha_meta_cierre?: string | null;
  compromiso_nota?: string | null;
  // Mapeo CRM Hunter: margen esperado (%) y riesgos/objeciones.
  margen_pct?: number | null;
  riesgos_objeciones?: string | null;
};
