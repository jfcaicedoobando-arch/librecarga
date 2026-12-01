/**
 * Buzón CxP: facturas de proveedor entregadas por operación.
 *
 * Contabilidad revisa el archivo en la vista previa, captura la factura desde
 * el embarque y marca el documento como capturado o rechazado.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { PageContainer } from "@/components/shared/PageContainer";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { PageHeader } from "@/components/shared/PageHeader";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTabsParam } from "@/hooks/shared/useTabsParam";
import { notifyError } from "@/lib/ui/appFeedback";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { type ChipBuzon } from "@/features/bandejas/domain/facturasEntrantesBuzon";
import { BuzonEntrantesKpis } from "@/features/bandejas/components/BuzonEntrantesKpis";
import {
  useCapturarFacturaEntrante, useFacturasEntrantesPendientes,
  useFacturasEntrantesPorEstado, useReactivarFacturaEntrante, useRechazarFacturaEntrante,
} from "@/features/cxp/hooks";
import { abrirFacturaEntrante, type FacturaEntranteRow } from "@/features/cxp/services";
import { FacturasEntrantesToolbar } from "@/features/bandejas/components/FacturasEntrantesToolbar";
import { FacturasEntrantesLista } from "@/features/bandejas/components/FacturasEntrantesLista";
import { useBuzonEntrantesFiltros } from "@/features/bandejas/hooks/useBuzonEntrantesFiltros";
import { BuzonEntrantesModales } from "@/features/bandejas/components/BuzonEntrantesModales";
import { useCapturaDesdeBuzon } from "@/features/bandejas/hooks/useCapturaDesdeBuzon";
import { useDocumentTitle } from "@/hooks/shared";

const BUZON_TABS = ["pendientes", "capturadas", "rechazadas"] as const;

export default function CxpBuzonEntrantes() {
  useDocumentTitle("Buzón de compras");
  const { canCapturarFacturaProveedor } = usePermissions();
  const { data: pendientes = [], isLoading, isError, refetch } = useFacturasEntrantesPendientes();
  const rechazar = useRechazarFacturaEntrante();
  const capturar = useCapturarFacturaEntrante();
  const reactivar = useReactivarFacturaEntrante();
  const { activeTab: tab, setActiveTab: setTab } = useTabsParam(BUZON_TABS, "pendientes");
  const capturadas = useFacturasEntrantesPorEstado("capturada", tab === "capturadas");
  const rechazadas = useFacturasEntrantesPorEstado("rechazada", tab === "rechazadas");

  const [aRechazar, setARechazar] = useState<FacturaEntranteRow | null>(null);
  const [aCapturar, setACapturar] = useState<FacturaEntranteRow | null>(null);
  const [enPrevia, setEnPrevia] = useState<FacturaEntranteRow | null>(null);
  const [aCorregir, setACorregir] = useState<FacturaEntranteRow | null>(null);
  const [aReactivar, setAReactivar] = useState<FacturaEntranteRow | null>(null);
  const captura = useCapturaDesdeBuzon();
  const { q, setQ, chip, setChip, orden, setOrden, resumen, filtradas } = useBuzonEntrantesFiltros(pendientes);

  const abrirArchivo = async (path: string, nombre: string) => {
    try { await abrirFacturaEntrante(path, nombre); }
    catch (error) { notifyError(undefined, { title: "No se pudo abrir el archivo", error, method: "ABRIR_FACTURA_ENTRANTE" }); }
  };

  const aplicarChip = (siguiente: ChipBuzon) => {
    setTab("pendientes");
    setChip((actual) => (actual === siguiente ? "todos" : siguiente));
  };

  const acciones = {
    onVer: (row: FacturaEntranteRow) => setEnPrevia(row),
    onVerXml: (row: FacturaEntranteRow) => void abrirArchivo(row.xml_path ?? row.archivo_path, row.xml_nombre ?? "cfdi.xml"),
    onCapturar: (row: FacturaEntranteRow) => { setEnPrevia(null); setACapturar(row); },
    onCrearFactura: (row: FacturaEntranteRow) => { setEnPrevia(null); void captura.iniciar(row); },
    onRechazar: (row: FacturaEntranteRow) => { setEnPrevia(null); setARechazar(row); },
    onCorregir: (row: FacturaEntranteRow) => { setEnPrevia(null); setACorregir(row); },
  };

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Buzón de facturas de proveedor"
        description="Documentos que operación recibió de los agentes y aún no se capturan en CxP."
      />
      <CargaGuard isLoading={isLoading} isError={isError} onRetry={refetch}
        errorTitle="No se pudo cargar el buzón de facturas" errorDescription="Revisa tu conexión y vuelve a intentar.">
        <BuzonEntrantesKpis total={resumen.total} atrasados={resumen.atrasados} sinXml={resumen.sinXml}
          chipActivo={chip} onChip={aplicarChip} />
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="pendientes" className="gap-1.5">
              Pendientes <Badge variant="neutral" size="sm">{resumen.total}</Badge>
            </TabsTrigger>
            <TabsTrigger value="capturadas" className="gap-1.5">
              Capturadas {capturadas.data && <Badge variant="neutral" size="sm">{capturadas.data.length}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="rechazadas" className="gap-1.5">
              Rechazadas {rechazadas.data && <Badge variant="neutral" size="sm">{rechazadas.data.length}</Badge>}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pendientes" className="space-y-3">
            <FacturasEntrantesToolbar q={q} onQChange={setQ} chip={chip} onChipChange={setChip}
              orden={orden} onOrdenChange={setOrden} visibles={filtradas.length} total={resumen.total} />
            {resumen.total > 0 && (
              <div role="status" className="flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
                <span>Mostrando {filtradas.length} de {resumen.total} pendiente(s).</span>
                {resumen.sinXml > 0 && <Badge variant="warning" size="sm">{resumen.sinXml} sin XML CFDI</Badge>}
              </div>
            )}
            <FacturasEntrantesLista rows={filtradas} isLoading={isLoading} puedeProcesar={canCapturarFacturaProveedor}
              tituloVacio={resumen.total === 0 ? "Buzón al día" : "Sin resultados"}
              textoVacio={resumen.total === 0 ? "No hay facturas de proveedor pendientes de capturar." : "Ningún documento coincide con la búsqueda o el filtro activo."}
              {...acciones} />
          </TabsContent>

          <TabsContent value="capturadas" className="space-y-3">
            <FacturasEntrantesLista rows={capturadas.data ?? []} isLoading={capturadas.isLoading}
              errorHistorial={capturadas.isError ? { onRetry: () => void capturadas.refetch(), retrying: capturadas.isFetching } : undefined}
              puedeProcesar={false} soloLectura tituloVacio="Sin documentos capturados"
              textoVacio="Aquí aparecerán los documentos que contabilidad ya capturó en CxP." {...acciones} />
          </TabsContent>

          <TabsContent value="rechazadas" className="space-y-3">
            <FacturasEntrantesLista rows={rechazadas.data ?? []} isLoading={rechazadas.isLoading}
              errorHistorial={rechazadas.isError ? { onRetry: () => void rechazadas.refetch(), retrying: rechazadas.isFetching } : undefined}
              puedeProcesar={false} soloLectura tituloVacio="Sin documentos rechazados"
              textoVacio="Aquí aparecerán los documentos devueltos a operación, con su motivo."
              {...acciones} onReactivar={(row) => { if (!reactivar.isPending) setAReactivar(row); }} />
          </TabsContent>
        </Tabs>

        <BuzonEntrantesModales
          puedeProcesar={canCapturarFacturaProveedor} acciones={acciones}
          enPrevia={enPrevia} onCerrarPrevia={() => setEnPrevia(null)}
          aCapturar={aCapturar} onCerrarCapturar={() => setACapturar(null)}
          capturarPendiente={capturar.isPending}
          onConfirmarCapturada={async (facturaId) => {
            if (!aCapturar || capturar.isPending) return;
            try { await capturar.mutateAsync({ id: aCapturar.id, facturaId }); setACapturar(null); } catch { /* el hook notifica */ }
          }}
          aRechazar={aRechazar} onCerrarRechazar={() => setARechazar(null)}
          rechazarPendiente={rechazar.isPending}
          onConfirmarRechazo={async (motivo) => {
            if (!aRechazar || rechazar.isPending) return;
            try { await rechazar.mutateAsync({ id: aRechazar.id, motivo }); setARechazar(null); } catch { /* el hook notifica */ }
          }}
          entranteCaptura={captura.entrante} onCerrarCaptura={captura.cerrar}
          aCorregir={aCorregir} onCerrarCorregir={() => setACorregir(null)}
        />
        <ConfirmActionDialog
          open={!!aReactivar}
          onOpenChange={(o) => { if (o || !reactivar.isPending) setAReactivar(null); }}
          title="Reactivar documento rechazado"
          description={aReactivar ? `El archivo «${aReactivar.nombre_archivo}» volverá a la bandeja de pendientes.` : ""}
          confirmLabel="Reactivar"
          isPending={reactivar.isPending}
          onConfirm={async () => {
            if (!aReactivar || reactivar.isPending) return;
            try {
              await reactivar.mutateAsync({ id: aReactivar.id, nombre: aReactivar.nombre_archivo });
              setAReactivar(null);
            } catch { /* el hook notifica */ }
          }}
        />
      </CargaGuard>
    </PageContainer>
  );
}
