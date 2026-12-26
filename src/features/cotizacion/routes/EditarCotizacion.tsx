import { useParams, useNavigate, Navigate } from "react-router";
import { DetailSkeleton } from "@/components/shared/skeletons";
import { PageContainer } from "@/components/shared/PageContainer";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { useClientesForSelect } from "@/features/cliente/hooks";
import { useCotizacion, useUpdateCotizacion, useCreateCotizacion } from "@/features/cotizacion/hooks";
import { useCotizacionCostos, useUpsertCotizacionCostos } from "@/features/cotizacion/hooks";
import { useRegistrarActividad } from "@/features/auditoria";
import { useAuth } from "@/lib/contexts/AuthContext";
import { usePermissions, useDocumentTitle } from "@/hooks/shared";
import { useCotizacionWizardForm } from "@/features/cotizacion/hooks";
import CotizacionWizardLayout from "@/features/cotizacion/components/CotizacionWizardLayout";
import type { EstadoCatalogoClientes } from "@/features/cotizacion/components/seccionDestinatario/EstadoConsultaClientes";
import type { NavigateFunction } from "react-router";
import type { CotizacionRow } from "@/features/cotizacion/hooks";
import type { CostoCotizacion } from "@/features/cotizacion/hooks";
import { useRegisterBreadcrumbLabel } from "@/lib/contexts/BreadcrumbContext";
import { motivoBloqueoEdicionCotizacion } from "@/features/cotizacion/domain/estadosEditables";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import EmptyState from "@/components/empty/EmptyState";
import { Lock } from "lucide-react";


export default function EditarCotizacion() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  // v13.823.355 (YAGNI r2 · P1): la edición general es de ventas/operación
  // (`puede_escribir_cotizaciones` en RLS). Con `canEdit` (que incluye
  // finanzas) contador/tesorero entraban al wizard y fallaban con 42501.
  const { canWriteCotizaciones } = usePermissions();
  const catalogoClientes = useClientesForSelect();
  const { data: cotizacion, isLoading, isError, refetch } = useCotizacion(id);
  useDocumentTitle(cotizacion?.folio ? `Editar cotización ${cotizacion.folio}` : "Editar cotización");
  useRegisterBreadcrumbLabel(id, cotizacion?.folio);
  const {
    data: costos, isLoading: costosLoading, isRefetchError: costosError,
    isFetching: costosFetching, refetch: refetchCostos,
  } = useCotizacionCostos(id);

  if (isLoading || costosLoading) {
    return <PageContainer><DetailSkeleton sections={1} /></PageContainer>;
  }

  if (isError) {
    return (
      <PageContainer>
        <ErrorState onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  if (!cotizacion || !canWriteCotizaciones) {
    return <Navigate to={`/cotizaciones/${id}`} replace />;
  }

  // B-11/B-12: antes rebotaba al detalle sin explicar nada. Ahora se muestra el
  // motivo del candado (estado no editable o cotización ya en operación).
  const motivoBloqueo = motivoBloqueoEdicionCotizacion(cotizacion);
  if (motivoBloqueo) {
    return (
      <PageContainer>
        <EmptyState
          icon={Lock}
          title="Edición bloqueada"
          description={motivoBloqueo}
          primaryAction={{ label: "Ver cotización", onClick: () => navigate(`/cotizaciones/${id}`) }}
        />
      </PageContainer>
    );
  }

  if (costos === undefined) {
    return (
      <PageContainer>
        <ErrorState
          title="No pudimos cargar los costos de la cotización"
          onRetry={() => void refetchCostos()}
        />
      </PageContainer>
    );
  }

  return (
    <>
      {costosError && (
        <ErrorStateInline
          title="No pudimos actualizar los costos"
          message="Se conservan los últimos costos disponibles y tu captura. Reintenta la consulta."
          onRetry={() => void refetchCostos()}
          retrying={costosFetching}
          className="m-4"
        />
      )}
      <EditarCotizacionForm
        cotizacion={cotizacion}
        costos={costos}
        clientes={catalogoClientes.data ?? []}
        catalogoClientes={catalogoClientes}
        navigate={navigate}
        userEmail={user?.email ?? ""}
      />
    </>
  );
}

function toastCotizacion({
  title,
  description,
  variant,
}: {
  title: string;
  description?: string;
  variant?: "destructive" | "default";
}) {
  if (variant === "destructive") {
    notifyError(undefined, { title, description, method: "EDITAR_COTIZACION_WIZARD" });
  } else {
    notifySuccess(undefined, { title, description });
  }
}

function EditarCotizacionForm({
  cotizacion,
  costos,
  clientes,
  catalogoClientes,
  navigate,
  userEmail,
}: {
  cotizacion: CotizacionRow;
  costos: CostoCotizacion[];
  clientes: { id: string; nombre: string }[];
  catalogoClientes: EstadoCatalogoClientes;
  navigate: NavigateFunction;
  userEmail: string;
}) {
  const w = useCotizacionWizardForm({
    navigate,
    toast: toastCotizacion,
    userEmail,
    clientes,
    mutations: {
      crearCotizacion: useCreateCotizacion(),
      updateCotizacion: useUpdateCotizacion(),
      upsertCostos: useUpsertCotizacionCostos(),
      registrarActividad: useRegistrarActividad(),
    },
    initialData: cotizacion,
    initialCostos: costos,
  });

  return (
    <CotizacionWizardLayout
      w={w}
      clientes={clientes}
      catalogoClientes={catalogoClientes}
      title={`Editar cotización ${cotizacion.folio}`}
      subtitle="Modifica los datos generales, ruta y conceptos de la cotización"
      onBack={() => navigate(`/cotizaciones/${cotizacion.id}`)}
      saveLabel="Guardar Cambios"
    />
  );
}
