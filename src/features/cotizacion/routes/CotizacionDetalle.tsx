import { useState } from "react";
import { useAuth } from "@/lib/contexts/AuthContext";
import type { AppRole } from "@/types/appRole";
import { useParams } from "react-router";
import { DetailSkeleton } from "@/components/shared/skeletons";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { CotizacionDetalleContenido } from "@/features/cotizacion/components/detalle/CotizacionDetalleContenido";
import { useCotizacionDetalleState } from "@/features/cotizacion/hooks";
import { useRegisterBreadcrumbLabel } from "@/lib/contexts/BreadcrumbContext";
import { PageContainer } from "@/components/shared/PageContainer";
import { DetailNotFound } from "@/components/shared/DetailNotFound";
import { FileX } from "lucide-react";

import { CotizacionDetalleHeader } from "@/features/cotizacion/components/detalle/CotizacionDetalleHeader";
import { useHistorialEnviosCotizacion } from "@/features/cotizacion/hooks/mutations/useEnviarCotizacionEmail";
import CotizacionInformativaDetalle from "./CotizacionInformativaDetalle";
import { usePdfExport } from "@/hooks/shared/usePdfExport";
import { useDocumentTitle } from "@/hooks/shared";

import { notifyError } from "@/lib/ui/appFeedback";
import { puedeEscribirCotizaciones } from "@/features/cotizacion/domain/cotizacion";
import { tieneImportesEfectivos } from "@/lib/domain/cotizacionDetalle";
import { mensajeCotizacionSinImportes } from "@/features/cotizacion/domain/cotizacionSinImportes";
import { cotizacionEnviablePorCorreo } from "@/features/cotizacion/domain/envioCotizacion";
import type { IdiomaCotizacionPdf } from "@/pdf/documents/cotizacionIdioma";

// Lazy-loaded PDF generator (jsPDF + autotable are heavy; only load on demand)
const handleExportarPdf = async (cotizacion: Parameters<typeof import("@/generators/cotizacionPdf").generarPdfCotizacion>[0], tasaIva: number, idioma: IdiomaCotizacionPdf) => {
  const { generarPdfCotizacion } = await import("@/generators/cotizacionPdf");
  await generarPdfCotizacion(cotizacion, tasaIva, idioma);
};

function faltaTarifaParaEmail(cotizacion: NonNullable<ReturnType<typeof useCotizacionDetalleState>["cotizacion"]>) {
  return (
    cotizacion.modo === "Marítimo" &&
    cotizacion.tipo_embarque !== "LCL" &&
    !cotizacion.tarifa_id &&
    !["CIF", "CFR", "CIP", "CPT", "DAP", "DDP", "DAT"].includes((cotizacion.incoterm ?? "").toUpperCase())
  );
}

export default function CotizacionDetalle() {
  const { id } = useParams<{ id: string }>();
  const { effectiveRole } = useAuth();
  // v13.823.346 — el envío por correo lo autoriza SALES en la edge function;
  // finanzas (contador/tesorero) veía el botón y recibía 403.
  const puedeEnviarEmail = puedeEscribirCotizaciones(effectiveRole as AppRole | null);

  const {
    cotizacion, isLoading, error, refetch, canEdit, tasaIva, embarquesVinculados,
    conceptosVentaUSD, conceptosVentaMXN,
    totalUSD, subtotalUSD, ivaUSD, subtotalMXN, ivaMXN, totalMXN, conceptosDescartados,
    nombreDestinatario,
    showConvertir, setShowConvertir,
    clienteForm, setClienteForm,
    handleCambiarEstado, abrirDialogConvertir, handleConvertir,
    convertirProspecto, navigate, aceptar,
  } = useCotizacionDetalleState(id);

  // M14 (Ola 7): sin este guard, dos clics rápidos generaban dos PDF y
  // cualquier error del generador se perdía en consola sin avisar al usuario.
  const { isExporting, run } = usePdfExport({ method: "EXPORTAR_PDF_COTIZACION" });

  const [enviarOpen, setEnviarOpen] = useState(false);
  const historial = useHistorialEnviosCotizacion(cotizacion?.id);
  const envios = historial.data ?? [];

  useRegisterBreadcrumbLabel(id, cotizacion?.folio);
  // B5 — sin esto la pestaña conservaba el título del landing público.
  useDocumentTitle(cotizacion?.folio ? `Cotización ${cotizacion.folio}` : "Cotización");


  if (!isLoading && !error && !cotizacion) {
    return (
      <DetailNotFound
        icon={FileX}
        title="Cotización no encontrada"
        description="La cotización no existe, fue eliminada o no tienes permiso para verla."
        backTo="/cotizaciones"
        backLabel="Volver a Cotizaciones"
      />
    );
  }

  if (cotizacion?.tipo_documento === "informativa") {
    return <CotizacionInformativaDetalle cotizacion={cotizacion} />;
  }

  return (
    <PageContainer>
      <CargaGuard
        isLoading={isLoading}
        isError={!!error}
        onRetry={() => refetch()}
        errorTitle="No pudimos cargar la cotización"
        errorDescription="Revisa tu conexión e intenta de nuevo."
      >
        {isLoading || !cotizacion ? (
          <DetailSkeleton sections={1} />
        ) : (
          <>
            <CotizacionDetalleHeader
              cotizacion={cotizacion}
              nombreDestinatario={nombreDestinatario}
              onBack={() => navigate("/cotizaciones")}
              onExportarPdf={(idioma) => {
                // B-081: no generamos PDF en $0.00 (se enviaban cotizaciones vacías).
                if (!tieneImportesEfectivos(cotizacion.conceptos_venta)) {
                  notifyError(undefined, mensajeCotizacionSinImportes(
                    cotizacion.estado,
                    !!cotizacion.embarque_id,
                  ));
                  return;
                }
                void run(() => handleExportarPdf(cotizacion, tasaIva, idioma));
              }}
              exportandoPdf={isExporting}
              // v13.823.355 (YAGNI r2 · P1): el botón se alinea con la función de
              // correo: prospecto sin oportunidad y estados terminales no envían.
              onEnviarEmail={
                puedeEnviarEmail && cotizacionEnviablePorCorreo(cotizacion) && !faltaTarifaParaEmail(cotizacion)
                  ? () => setEnviarOpen(true)
                  : undefined
              }
              yaEnviada={envios.length > 0}
            />

            <CotizacionDetalleContenido
              cotizacion={cotizacion}
              id={id!}
              canEdit={canEdit}
              effectiveRole={effectiveRole as AppRole | null}
              embarquesVinculados={embarquesVinculados}
              historialEnvios={{
                envios,
                isLoading: historial.isLoading,
                isError: historial.isError,
                isFetching: historial.isFetching,
                onRetry: () => void historial.refetch(),
              }}
              totales={{
                tasaIva, conceptosVentaUSD, conceptosVentaMXN,
                totalUSD, subtotalUSD, ivaUSD, subtotalMXN, ivaMXN, totalMXN, conceptosDescartados,
              }}
              dialogos={{ showConvertir, setShowConvertir, enviarOpen, setEnviarOpen }}
              acciones={{
                clienteForm, setClienteForm, handleCambiarEstado,
                abrirDialogConvertir, handleConvertir, convertirProspecto, navigate,
                aceptar,
              }}
            />
          </>
        )}
      </CargaGuard>
    </PageContainer>
  );
}
