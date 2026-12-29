/**
 * v13.510.1 — Modales y vista previa del buzón CxP, extraídos de la ruta para
 * respetar el límite de 200 líneas por archivo (Power of 10).
 */
import { PreviaFacturaEntranteSheet } from "./PreviaFacturaEntranteSheet";
import { MarcarCapturadaDialog } from "./MarcarCapturadaDialog";
import { RechazarFacturaEntranteDialog } from "./RechazarFacturaEntranteDialog";
import { CorregirDatosEntranteDialog, DialogNuevaFacturaProveedor } from "@/features/cxp";
import type { FacturaEntranteRow } from "@/features/cxp/services";
import type { EntranteParaCaptura } from "@/features/cxp/types";

interface AccionesFila {
  onVerXml: (row: FacturaEntranteRow) => void;
  onCapturar: (row: FacturaEntranteRow) => void;
  onCrearFactura: (row: FacturaEntranteRow) => void;
  onRechazar: (row: FacturaEntranteRow) => void;
}

interface Props {
  puedeProcesar: boolean;
  acciones: AccionesFila;
  enPrevia: FacturaEntranteRow | null;
  onCerrarPrevia: () => void;
  aCapturar: FacturaEntranteRow | null;
  onCerrarCapturar: () => void;
  capturarPendiente: boolean;
  onConfirmarCapturada: (facturaId: string) => Promise<void>;
  aRechazar: FacturaEntranteRow | null;
  onCerrarRechazar: () => void;
  rechazarPendiente: boolean;
  onConfirmarRechazo: (motivo: string) => Promise<void>;
  entranteCaptura: EntranteParaCaptura | null;
  onCerrarCaptura: () => void;
  /** v13.618.0 — Documento en corrección (importe faltante, proveedor, conceptos). */
  aCorregir?: FacturaEntranteRow | null;
  onCerrarCorregir?: () => void;
}

export function BuzonEntrantesModales({
  puedeProcesar, acciones, enPrevia, onCerrarPrevia, aCapturar, onCerrarCapturar,
  capturarPendiente, onConfirmarCapturada, aRechazar, onCerrarRechazar,
  rechazarPendiente, onConfirmarRechazo, entranteCaptura, onCerrarCaptura,
  aCorregir = null, onCerrarCorregir,
}: Props) {
  return (
    <>
      <PreviaFacturaEntranteSheet
        row={enPrevia}
        onOpenChange={(v) => { if (!v) onCerrarPrevia(); }}
        puedeProcesar={puedeProcesar}
        onVerXml={acciones.onVerXml}
        onCapturar={acciones.onCapturar}
        onCrearFactura={acciones.onCrearFactura}
        onRechazar={acciones.onRechazar}
      />

      {aCapturar && <MarcarCapturadaDialog
        key={aCapturar.id}
        open
        proveedorId={aCapturar.proveedor_id}
        proveedor={aCapturar.proveedores?.nombre}
        onOpenChange={(v) => { if (!v) onCerrarCapturar(); }}
        embarqueId={aCapturar.embarque_id}
        expediente={aCapturar.embarques?.expediente}
        nombreArchivo={aCapturar.nombre_archivo}
        pendiente={capturarPendiente}
        onConfirm={onConfirmarCapturada}
      />}

      <DialogNuevaFacturaProveedor
        key={entranteCaptura?.id}
        open={Boolean(entranteCaptura)}
        onOpenChange={(v) => { if (!v) onCerrarCaptura(); }}
        entrante={entranteCaptura}
        onCapturada={onCerrarCaptura}
      />

      <RechazarFacturaEntranteDialog
        key={aRechazar?.id}
        open={Boolean(aRechazar)}
        onOpenChange={(v) => { if (!v) onCerrarRechazar(); }}
        nombreArchivo={aRechazar?.nombre_archivo}
        expediente={aRechazar?.embarques?.expediente}
        pendiente={rechazarPendiente}
        onConfirm={onConfirmarRechazo}
      />

      <CorregirDatosEntranteDialog
        row={aCorregir}
        onOpenChange={(v) => { if (!v) onCerrarCorregir?.(); }}
      />
    </>
  );
}
