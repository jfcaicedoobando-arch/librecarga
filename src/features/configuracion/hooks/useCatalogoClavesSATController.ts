/**
 * Controlador del catálogo de claves SAT (productos/servicios): carga, alta,
 * edición y baja, con invalidación de queries relacionadas.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { queryKeys } from "@/lib/query";
import {
  fetchCatalogoClavesSat,
  insertCatalogoClaveSat,
  updateCatalogoClaveSat,
  deleteCatalogoClaveSat,
} from "@/features/configuracion/services/catalogoClavesSat";
import { tasaFromTipo, type Draft, type Row } from "@/features/configuracion/components/CatalogoClavesSATCard.constants";
import { esTipoIvaSat } from "@/lib/financial/tipoIvaSat";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";

export function useCatalogoClavesSATController() {
  const { organizationId } = useOrgActiva();
  const qc = useQueryClient();

  const { data: rows = [], isLoading, isError, isFetching, refetch } = useQuery<Row[]>({
    queryKey: queryKeys.configuracion.catalogoClavesSat(organizationId),
    enabled: !!organizationId,
    queryFn: async (): Promise<Row[]> => {
      const items = await fetchCatalogoClavesSat(organizationId!);
      return items.map((item) => ({
        ...item,
        tipo_iva: esTipoIvaSat(item.tipo_iva) ? item.tipo_iva : "gravado_16",
      }));
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: queryKeys.configuracion.catalogoClavesSat(organizationId) });
    qc.invalidateQueries({ queryKey: queryKeys.productosCatalogo(organizationId) });
  };

  const handleError = (err: unknown) =>
    notifyError(undefined, { title: "No se pudo guardar el producto", error: err, method: "CATALOGO_PRODUCTOS" });

  const buildPayload = (d: Draft) => ({
    patron: d.patron.trim(),
    clave_sat: d.clave_sat.trim(),
    activo: d.activo,
    tipo_iva: d.tipo_iva,
    tasa_iva_default: tasaFromTipo(d.tipo_iva),
    clave_unidad_sat: d.clave_unidad_sat,
  });

  const addMut = useMutation({
    mutationFn: async (d: Draft) => {
      if (!organizationId) throw new Error("Sin organización");
      await insertCatalogoClaveSat(organizationId, buildPayload(d));
    },
    onSuccess: () => { invalidate(); notifySuccess(undefined, { title: "Producto agregado" }); },
    onError: handleError,
  });

  const updateMut = useMutation({
    mutationFn: async (vars: { id: string; d: Draft }) => {
      if (!organizationId) throw new Error("Sin organización");
      await updateCatalogoClaveSat(organizationId, vars.id, buildPayload(vars.d));
    },
    onSuccess: () => { invalidate(); notifySuccess(undefined, { title: "Producto actualizado" }); },
    onError: handleError,
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      if (!organizationId) throw new Error("Sin organización");
      await deleteCatalogoClaveSat(organizationId, id);
    },
    onSuccess: () => { invalidate(); notifySuccess(undefined, { title: "Producto eliminado" }); },
    onError: handleError,
  });

  return { rows, isLoading, isError, isFetching, refetch, addMut, updateMut, deleteMut };
}
