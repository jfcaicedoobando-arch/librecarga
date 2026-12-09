/**
 * Catálogo canónico de estados de embarque y modos de transporte.
 * Promovido a `src/lib/domain/` para compartir entre `embarques`, `portal`
 * y `portal-agente` sin cruzar fronteras entre features.
 */

// v13.303.22 — Nuevo orden del happy path: Arribo va antes de En Aduana
// (Borrador → Confirmado → En Tránsito → Arribo → En Aduana → Entregado →
// EIR → Cerrado). El estado `Llegada` queda deprecado (sale del workflow) y
// sólo persiste en el enum de BD para respetar históricos, con rescate a
// Arribo/En Aduana.
//
// v13.303.21 — Estado intermedio `Cotización` (Propuesta) eliminado del
// workflow: Borrador salta directo a Confirmado. El valor sigue en el enum
// como deprecado.
//
// v13.302.11 — `En Proceso` es un estado lateral del grafo. NO forma parte
// del happy path lineal, pero SÍ debe aparecer en filtros/conteos y tener
// una transición de salida via `getSiguienteEstado`. Ver
// `useEmbarqueEstadoActions.helpers.ts`.
// v13.380.0 — Nuevo estado `Por liquidar` entre EIR y Cerrado: cierre
// operativo terminado (el operador ya no tiene tareas) pero cierre financiero
// pendiente (falta cobrar al cliente y/o pagar al proveedor).
export const ESTADOS_EMBARQUE = [
  "Borrador", "Confirmado", "En Tránsito",
  "Arribo", "En Aduana", "Entregado", "EIR", "Por liquidar", "Cerrado",
] as const;

export const ESTADOS_ACTIVOS = [
  "Confirmado", "En Tránsito", "En Proceso", "Arribo", "En Aduana", "Entregado",
] as const;

export const MODOS_TRANSPORTE = ["Marítimo", "Aéreo", "Terrestre", "Multimodal"] as const;
