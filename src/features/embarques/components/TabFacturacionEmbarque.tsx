import { FilePlus2, ListChecks, FileText, Lock } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DetalleActionBar, type DetalleActionItem } from "@/components/shared/DetalleActionBar";
import { DialogGenerarProforma } from "./DialogGenerarProforma";
import { ResumenConceptosVenta } from "./facturacion/ResumenConceptosVenta";
import { HistorialProformas } from "./facturacion/HistorialProformas";
import { FlujoFacturacionStepper } from "./facturacion/FlujoFacturacionStepper";
import { HistorialFacturas } from "./facturacion/HistorialFacturas";
import { ProformaInconsistenteAlert } from "./facturacion/ProformaInconsistenteAlert";
import { AvisoProformasRechazadas } from "./facturacion/AvisoProformasRechazadas";
import { DialogEliminarProforma } from "./facturacion/DialogEliminarProforma";
import { useTabFacturacionState } from "@/features/embarques/hooks/useTabFacturacionState";
import { usePermissions } from "@/hooks/shared";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { useClienteAutorizacion } from "@/features/cliente/hooks/useClienteAutorizacion";
import { contarFacturasEmitidas, facturaEmitida } from "@/lib/domain/etiquetaCicloProforma";
import type { Tables } from "@/types/db";
import { detalleConceptosEnFactura } from "./facturacion/estadoConceptoFactura";

type EmbarqueRow = Tables<'embarques'>;

interface Factura {
  id: string;
  numero: string;
  total: number;
  moneda: string;
  fecha_emision: string;
  estado: string;
  proforma_id?: string | null;
  factura_pdf_url?: string | null;
  factura_xml_url?: string | null;
}

interface Props {
  facturas: Factura[];
  canEdit: boolean;
  embarque: EmbarqueRow;
}

export function TabFacturacionEmbarque({ facturas, canEdit: canEditProp, embarque }: Props) {
  // v13.334.8 — Un embarque Cerrado tiene bloqueada la edición de conceptos a
  // nivel BD (trigger `trg_bloquear_cierre`). Se refleja en la UI para no
  // ofrecer acciones que fallarían con un error técnico.
  // v13.823.278 — el permiso genérico del embarque (operaciones o finanzas) NO
  // basta para proformas: generar/eliminar/aprobar exige `PROFORMAS_ESCRITURA`
  // (espejo de las policies RLS). Comercial y ventas siguen viendo el tab en
  // sólo lectura, sin perder sus permisos de costos ni documentos.
  const { canEditarProforma, role } = usePermissions();
  const canVerFacturacion = hasRouteAccess(role, "/facturacion");
  const { autorizacion } = useClienteAutorizacion(embarque.cliente_id);
  const s = useTabFacturacionState(embarque, canEditProp && canEditarProforma, facturas);
  const {
    embarqueCerrado, embarqueBorrador, canEdit, tasaIva, conceptos, contenedores, proformas,
    estadosConceptos, conceptosElegibles, conceptosHuerfanos, borradorVacio,
    eliminarProforma, proformaAEliminar, setProformaAEliminar,
    dialogOpen, setDialogOpen, dialogInitialFiltro, dialogRefacturacion, abrirGenerarProforma,
    handleDescargarProforma, registerRef,
  } = s;

  // B9: una proforma cuenta como facturada sólo si su factura ya se emitió
  // (Borrador / Por timbrar siguen siendo preparación).
  const proformasEmitidasSet = new Set(
    facturas.filter(f => facturaEmitida({ estado: f.estado }) && f.proforma_id).map(f => f.proforma_id as string),
  );
  const proformasEmitidasCount = proformas.filter(p => proformasEmitidasSet.has(p.id)).length;

  // Barra unificada arriba del tab. Reutiliza `useFocusSection` para saltar
  // a las secciones (Proformas / Facturas) sin duplicar handlers.
  // R179-02: la acción superior usa el mismo criterio elegible que el modal.
  const hayConceptosPendientes = conceptosElegibles.length > 0;
  const scrollTo = (id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-focus="${id}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const actionPrimary: DetalleActionItem | null = hayConceptosPendientes && canEdit
    ? { id: "gen-proforma", label: "Generar proforma", icon: FilePlus2, onClick: () => abrirGenerarProforma() }
    : null;
  const actionSecondary: DetalleActionItem[] = [];
  if (proformas.length > 0) {
    actionSecondary.push({
      id: "ver-proformas", label: "Ver proformas", icon: ListChecks,
      onClick: () => scrollTo("proformas"),
    });
  }
  if (facturas.length > 0 && canVerFacturacion) {
    actionSecondary.push({
      id: "ver-facturas", label: "Ver facturas", icon: FileText,
      onClick: () => scrollTo("cxc"),
    });
  }

  return (
    <div className="space-y-4">
      {embarqueBorrador && (
        <Alert variant="warning">
          <Lock className="h-4 w-4" />
          <AlertTitle>Embarque en borrador</AlertTitle>
          <AlertDescription>
            Confirma el embarque (pestaña Resumen) para generar o aprobar proformas.
            Mientras esté en borrador sus datos pueden cambiar y la proforma quedaría desalineada.
          </AlertDescription>
        </Alert>
      )}
      {embarqueCerrado && (
        <Alert variant="warning">
          <Lock className="h-4 w-4" />
          <AlertTitle>Embarque cerrado</AlertTitle>
          <AlertDescription>
            La facturación de este embarque está bloqueada. Reabre el embarque desde la
            pestaña Cierre para generar, editar o eliminar proformas.
          </AlertDescription>
        </Alert>
      )}
      <DetalleActionBar primary={actionPrimary} secondary={actionSecondary} />
      <FlujoFacturacionStepper
        conceptosCount={conceptos.length}
        facturadosCount={Array.from(estadosConceptos.values()).filter(e => e === "facturado").length}
        conceptosEnFacturaDetalle={detalleConceptosEnFactura(Array.from(estadosConceptos.values()))}
        proformasCount={proformas.length}
        proformasConvertidasCount={proformas.filter(p => p.estado_proforma === "facturada").length}
        proformasEmitidasCount={proformasEmitidasCount}
        facturasCount={facturas.length}
        facturasEmitidasCount={contarFacturasEmitidas(facturas)}
      />
      <div ref={registerRef("venta-pendientes")} data-focus="venta-pendientes">
        <ResumenConceptosVenta
          conceptos={conceptos}
          contenedores={contenedores}
          tasaIva={tasaIva}
          canEdit={canEdit}
          estadosConceptos={estadosConceptos}
          onGenerarProformaContenedor={(contenedorId) => abrirGenerarProforma(contenedorId)}
        />
      </div>

      {borradorVacio && canEdit && (
        <ProformaInconsistenteAlert
          proformaBorrador={borradorVacio}
          conceptosPendientes={conceptosHuerfanos}
          embarqueId={embarque.id}
          onEliminarBorrador={() => setProformaAEliminar({ id: borradorVacio.id, numero: borradorVacio.numero })}
        />
      )}

      <AvisoProformasRechazadas proformas={proformas} />

      <div ref={registerRef("proformas")} data-focus="proformas">
        <HistorialProformas
          facturas={facturas}
          proformas={proformas}
          requiereAutorizacionProforma={autorizacion.requiereAutorizacionProforma}
          canEdit={canEdit}
          isDeleting={eliminarProforma.isPending}
          onDescargar={handleDescargarProforma}
          onEliminar={(id, numero) => setProformaAEliminar({ id, numero })}
        />
      </div>

      <div ref={registerRef("cxc")} data-focus="cxc">
        <HistorialFacturas facturas={facturas} proformas={proformas} canVerFacturacion={canVerFacturacion} />
      </div>

      <DialogGenerarProforma
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        embarque={embarque}
        conceptosPendientes={conceptosElegibles}
        initialFiltroContenedor={dialogInitialFiltro}
        initialNotas={dialogRefacturacion?.notas_sugeridas}
        initialConceptoIds={dialogRefacturacion?.conceptos}
      />

      <DialogEliminarProforma
        proformaAEliminar={proformaAEliminar}
        isPending={eliminarProforma.isPending}
        onCancel={() => setProformaAEliminar(null)}
        onConfirm={async () => {
          if (!proformaAEliminar) return;
          try {
            await eliminarProforma.mutateAsync({
              proformaId: proformaAEliminar.id,
              embarqueId: embarque.id,
              numero: proformaAEliminar.numero,
            });
            setProformaAEliminar(null);
          } catch {
            // Error manejado en hook
          }
        }}
      />
    </div>
  );
}
