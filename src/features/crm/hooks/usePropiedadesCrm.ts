import { crm } from "../queryKeys";
/**
 * Hooks de propiedades configurables y sus valores (Fase 3).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import {
  actualizarPropiedad, archivarOpcion, crearOpcion, crearPropiedad, fetchPropiedades, renombrarOpcion,
  type CambioPropiedad, type NuevaPropiedad, type ObjetoCrm, type OpcionCrm,
} from "@/features/crm/services/propiedadesCrm";
import { ConflictoValorCrm, fetchValores, guardarValor, type ValorCrmPersistido, type ValorEntrada } from "@/features/crm/services/valoresCrm";
import type { TipoPropiedad } from "@/features/crm/services/propiedadesCrm";

const BASE = crm.propiedades.all;

export function usePropiedadesCrm(objeto: ObjetoCrm) {
  return useQuery({ queryKey: crm.propiedades.objeto(objeto), queryFn: () => fetchPropiedades(objeto), staleTime: 5 * 60_000 });
}

export function useValoresCrm(registroId: string) {
  return useQuery({ queryKey: crm.propiedades.valores(registroId), queryFn: () => fetchValores(registroId), enabled: registroId !== "" });
}

function useMutacion<V>(fn: (v: V) => Promise<void>, ok: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { if (ok) notifySuccess(undefined, { title: ok }); void qc.invalidateQueries({ queryKey: BASE }); void qc.invalidateQueries({ queryKey: crm.scoring.all }); },
    onError: (error: Error, variables) => notifyError(undefined, { title: "No se pudo guardar la propiedad", description: getErrorMessage(error),
      error, method: "CRM_PROPIEDADES_MUTACION", context: { variables } }),
  });
}

export function useCrearPropiedad() {
  return useMutacion((p: NuevaPropiedad) => crearPropiedad(p), "Propiedad creada");
}

export function useActualizarPropiedad() {
  return useMutacion(({ id, cambio }: { id: string; cambio: CambioPropiedad }) => actualizarPropiedad(id, cambio), "");
}

export type AccionOpcion =
  | { tipo: "crear"; propiedadId: string; etiqueta: string; orden: number }
  | { tipo: "renombrar"; propiedadId: string; opcion: OpcionCrm; etiqueta: string }
  | { tipo: "archivar"; id: string; archivada: boolean };

export function useOpcionPropiedad() {
  return useMutacion((a: AccionOpcion) => {
    if (a.tipo === "crear") return crearOpcion(a.propiedadId, a.etiqueta, a.orden);
    if (a.tipo === "renombrar") return renombrarOpcion(a.propiedadId, a.opcion, a.etiqueta);
    return archivarOpcion(a.id, a.archivada);
  }, "");
}

export interface GuardarValorInput { propiedadId: string; tipo: TipoPropiedad; valor: ValorEntrada; version: string | null }

export function useGuardarValorCrm(registroId: string) {
  const qc = useQueryClient();
  const valoresKey = crm.propiedades.valores(registroId);
  return useMutation({
    mutationFn: ({ propiedadId, tipo, valor, version }: GuardarValorInput) => guardarValor(propiedadId, registroId, tipo, valor, version),
    onSuccess: (confirmado, { propiedadId, version }) => {
      qc.setQueryData<ValorCrmPersistido[]>(valoresKey, (anteriores) => {
        if (!anteriores) return anteriores;
        const previo = anteriores.find((v) => v.propiedad_id === propiedadId);
        if ((previo?.updated_at ?? null) !== version) return anteriores;
        return [...anteriores.filter((v) => v.propiedad_id !== propiedadId), confirmado];
      });
      void qc.invalidateQueries({ queryKey: BASE });
      void qc.invalidateQueries({ queryKey: crm.scoring.all });
    },
    onError: (error: Error) => {
      if (error instanceof ConflictoValorCrm) void qc.invalidateQueries({ queryKey: valoresKey });
      notifyError(undefined, { title: "No se pudo guardar la propiedad", description: getErrorMessage(error),
        error, method: "CRM_PROPIEDADES_MUTACION" });
    },
  });
}
