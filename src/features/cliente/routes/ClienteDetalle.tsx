import { normalizarTipoCliente } from "@/features/cliente/utils/tipoCliente";
import { useParams } from "react-router";
import ClienteSummaryCards from "@/features/cliente/components/ClienteSummaryCards";
import { ClienteCoordinadorCard } from "@/features/cliente/components/detalle/ClienteCoordinadorCard";
import { ClienteDetalleDialogs } from "@/features/cliente/components/detalle/ClienteDetalleDialogs";
import {
  ClienteDetalleHeader,
  ClienteLoadingState,
  ClienteNotFoundState,
} from "@/features/cliente/components/detalle/ClienteDetalleHeader";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { getErrorMessage } from "@/lib/errors";
import { useClienteDetalleController } from "@/features/cliente/hooks";
import { useRegisterBreadcrumbLabel } from "@/lib/contexts/BreadcrumbContext";
import { formatNombreEntidad } from "@/lib/formatNombreEntidad";
import { PageContainer } from "@/components/shared/PageContainer";
import { ClienteDetalleTabs } from "./_sections/ClienteDetalleTabs";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import {
  contarContactos,
  mapClienteFormulario,
  mapClienteHeader,
  mapFinancialSummary,
} from "./clienteDetalleMappers";

export default function ClienteDetalle() {
  const { id } = useParams<{ id: string }>();
  const {
    navigate,
    cliente,
    loadingCliente,
    errorCliente,
    refetchCliente,
    contactos,
    loadingContactos,
    errorContactos, refetchContactos, fetchingContactos,
    embarquesCliente,
    loadingEmbarques,
    errorEmbarques, refetchEmbarques, fetchingEmbarques,
    cotizacionesCliente,
    loadingCotizaciones,
    errorCotizaciones, refetchCotizaciones, fetchingCotizaciones,
    financials,
    errorFinancials, refetchFinancials, fetchingFinancials,
    canEdit,
    canViewFinancials = true,
    isContactSaving,
    isClientSaving,
    isContactDeleting,
    contactDialogOpen,
    setContactDialogOpen,
    editingContacto,
    editClienteOpen,
    setEditClienteOpen,
    deleteDialogOpen,
    closeDeleteDialog,
    handleSaveContacto,
    handleSaveCliente,
    startDelete,
    confirmDelete,
    openNewContact,
    openEditContact,
  } = useClienteDetalleController();
  useDocumentTitle(!loadingCliente && !errorCliente && cliente?.nombre
    ? `Cliente: ${formatNombreEntidad(cliente.nombre)}` : "Cliente");
  useRegisterBreadcrumbLabel(id, cliente?.nombre ? formatNombreEntidad(cliente.nombre) : undefined);

  if (errorCliente) {
    return (
      <PageContainer>
        <ErrorStateInline message={getErrorMessage(errorCliente)} onRetry={() => refetchCliente()} />
      </PageContainer>
    );
  }
  if (loadingCliente) return <ClienteLoadingState />;
  if (!cliente) return <ClienteNotFoundState />;

  return (
    <PageContainer>
      <ClienteDetalleHeader
        cliente={mapClienteHeader(cliente)}
        canEdit={canEdit}
        onBack={() => navigate("/clientes")}
        onEdit={() => setEditClienteOpen(true)}
      />

      {errorFinancials && (
        <ErrorStateInline
          title={financials ? "No pudimos actualizar los datos financieros" : "No pudimos cargar los datos financieros"}
          message={`${financials ? "Se muestran los últimos importes disponibles. " : ""}${getErrorMessage(errorFinancials)}`}
          onRetry={() => void refetchFinancials()}
          retrying={fetchingFinancials}
        />
      )}
      <ClienteSummaryCards
        embarques={embarquesCliente.length}
        cotizaciones={cotizacionesCliente.length}
        contactos={loadingContactos || errorContactos ? null : contarContactos(contactos.length, cliente.contacto)}
        showProfit={canViewFinancials}
        {...mapFinancialSummary(financials)}
      />

      <ClienteCoordinadorCard clienteId={cliente.id} tipoCliente={normalizarTipoCliente(cliente.tipo_cliente)} />

      <ClienteDetalleTabs
        cliente={cliente}
        consultaContactos={{
          contactos,
          isLoading: loadingContactos,
          error: errorContactos,
          onRetry: refetchContactos,
          isFetching: fetchingContactos,
        }}
        canEdit={canEdit}
        embarquesCliente={embarquesCliente}
        loadingEmbarques={loadingEmbarques}
        errorEmbarques={errorEmbarques}
        refetchEmbarques={refetchEmbarques}
        fetchingEmbarques={fetchingEmbarques}
        cotizacionesCliente={cotizacionesCliente}
        loadingCotizaciones={loadingCotizaciones}
        errorCotizaciones={errorCotizaciones}
        refetchCotizaciones={refetchCotizaciones}
        fetchingCotizaciones={fetchingCotizaciones}
        openNewContact={openNewContact}
        openEditContact={openEditContact}
        startDelete={startDelete}
      />

      <ClienteDetalleDialogs key={cliente.id}
        cliente={mapClienteFormulario(cliente)}
        contactDialogOpen={contactDialogOpen}
        setContactDialogOpen={setContactDialogOpen}
        editingContacto={editingContacto}
        handleSaveContacto={handleSaveContacto}
        isContactSaving={isContactSaving}
        editClienteOpen={editClienteOpen}
        setEditClienteOpen={setEditClienteOpen}
        handleSaveCliente={handleSaveCliente}
        isClientSaving={isClientSaving}
        deleteDialogOpen={deleteDialogOpen}
        closeDeleteDialog={closeDeleteDialog}
        confirmDelete={confirmDelete}
        isContactDeleting={isContactDeleting}
      />
    </PageContainer>
  );
}
