import { crm } from "../queryKeys";
/**
 * Hooks del CRM por objetos (Fase 2): Empresas, Contactos y vínculos.
 * Todas las llaves cuelgan de ['crm','objetos'] para invalidar en bloque.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import {
  crearContacto, crearEmpresa, fetchContacto, fetchContactos, fetchEmpresa, fetchEmpresas,
  type ContactoRow, type EmpresaRow, type NuevoContactoInput, type Pagina, type ValorInicial,
} from "@/features/crm/services/objetosCrm";
import { pasarAProspecto } from "@/features/crm/services/estadoEmpresaCrm";
import { eliminarEmpresa } from "@/features/crm/services/eliminarEmpresaCrm";
import {
  contactosDeEmpresa, contactosDeOportunidad, desligar, empresasDeContacto, empresasDeOportunidad,
  ligar, oportunidadesDe, type TipoVinculo, type VinculoCrmRow,
} from "@/features/crm/services/vinculosCrm";

export function useEmpresasCrm(busqueda: string, pagina: number) {
  return useQuery({
    queryKey: crm.objetos.list("empresas", busqueda, pagina),
    queryFn: () => fetchEmpresas(busqueda, pagina),
    placeholderData: keepPreviousData,
  });
}

export function useContactosCrm(busqueda: string, pagina: number) {
  return useQuery({
    queryKey: crm.objetos.list("contactos", busqueda, pagina),
    queryFn: () => fetchContactos(busqueda, pagina),
    placeholderData: keepPreviousData,
  });
}

/** Lista paginada de un objeto (una sola consulta según `objeto`). */
export function useListaObjetosCrm(
  objeto: "empresa" | "contacto", busqueda: string, pagina: number, letra = "todas", estado = "todos",
) {
  return useQuery({
    queryKey: crm.objetos.list(objeto === "empresa" ? "empresas" : "contactos", busqueda, pagina, letra, estado),
    queryFn: (): Promise<Pagina<EmpresaRow | ContactoRow>> =>
      objeto === "empresa" ? fetchEmpresas(busqueda, pagina, letra, estado) : fetchContactos(busqueda, pagina),
    placeholderData: keepPreviousData,
  });
}

/** Pasa una empresa de Lead a Prospecto (entra al embudo). */
export function usePasarAProspecto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (empresaId: string) => pasarAProspecto(empresaId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: crm.all });
      notifySuccess(undefined, { title: "La empresa ya es prospecto y entró al embudo" });
    },
    onError: (error: Error) => notifyError(undefined, {
      title: "No se pudo pasar a prospecto", description: error.message, error, method: "CRM_PASAR_A_PROSPECTO",
    }),
  });
}

export function useEmpresaCrm(id?: string) {
  return useQuery({ queryKey: crm.objetos.detail("empresa", id), queryFn: () => fetchEmpresa(id!), enabled: !!id });
}

export function useContactoCrm(id?: string) {
  return useQuery({ queryKey: crm.objetos.detail("contacto", id), queryFn: () => fetchContacto(id!), enabled: !!id });
}

/** Lista de registros ligados a un objeto. */
export type Relacion =
  | "contactos-de-empresa" | "empresas-de-contacto"
  | "oportunidades-de-empresa" | "oportunidades-de-contacto"
  | "empresas-de-oportunidad" | "contactos-de-oportunidad";

const LECTORES: Record<Relacion, (id: string) => Promise<VinculoCrmRow[]>> = {
  "contactos-de-empresa": contactosDeEmpresa,
  "empresas-de-contacto": empresasDeContacto,
  "oportunidades-de-empresa": (id) => oportunidadesDe("empresa", id),
  "oportunidades-de-contacto": (id) => oportunidadesDe("contacto", id),
  "empresas-de-oportunidad": empresasDeOportunidad,
  "contactos-de-oportunidad": contactosDeOportunidad,
};

export function useRelacionCrm(relacion: Relacion, id: string) {
  return useQuery({ queryKey: crm.objetos.relacion(relacion, id), queryFn: () => LECTORES[relacion](id) });
}

function useInvalidarObjetos() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: crm.objetos.all });
}

export function useCrearEmpresaCrm() {
  const qc = useQueryClient();
  const invalidar = useInvalidarObjetos();
  return useMutation({
    mutationFn: (input: string | { nombre: string; valores: ValorInicial[] }) =>
      typeof input === "string" ? crearEmpresa(input) : crearEmpresa(input.nombre, input.valores),
    onSuccess: () => {
      notifySuccess(undefined, { title: "Empresa creada" });
      void invalidar();
      void qc.invalidateQueries({ queryKey: crm.dashboardAll });
    },
    onError: (error: Error) => notifyError(undefined, { title: "No se pudo crear la empresa", description: getErrorMessage(error), error, method: "CRM_CREAR_EMPRESA" }),
  });
}

export function useCrearContactoCrm() {
  const invalidar = useInvalidarObjetos();
  return useMutation({
    mutationFn: (input: NuevoContactoInput) => crearContacto(input),
    onSuccess: () => { notifySuccess(undefined, { title: "Contacto creado" }); void invalidar(); },
    onError: (error: Error) => notifyError(undefined, { title: "No se pudo crear el contacto", description: getErrorMessage(error), error, method: "CRM_CREAR_CONTACTO" }),
  });
}

export interface VinculoInput { tipo: TipoVinculo; aId: string; bId: string; quitar?: boolean }

export function useVinculoCrm() {
  const invalidar = useInvalidarObjetos();
  return useMutation({
    mutationFn: ({ tipo, aId, bId, quitar }: VinculoInput) =>
      quitar ? desligar(tipo, aId, bId) : ligar(tipo, aId, bId),
    onSuccess: (_d, v) => { notifySuccess(undefined, { title: v.quitar ? "Vínculo quitado" : "Registro ligado" }); void invalidar(); },
    onError: (error, context) => notifyError(undefined, { title: "No se pudo actualizar el vínculo", error, context: { ...context }, method: "CRM_ACTUALIZAR_VINCULO" }),
  });
}

/** Elimina (baja lógica) una empresa que todavía no es cliente. */
export function useEliminarEmpresaCrm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (empresaId: string) => eliminarEmpresa(empresaId),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: crm.all }); notifySuccess(undefined, { title: "Empresa eliminada" }); },
    onError: (error: Error) => notifyError(undefined, {
      title: "No se pudo eliminar la empresa", description: error.message, error, method: "CRM_ELIMINAR_EMPRESA",
    }),
  });
}
