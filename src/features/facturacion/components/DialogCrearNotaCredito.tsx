/**
 * DialogCrearNotaCredito — captura una NC (CFDI tipo E) ligada a una factura
 * y opcionalmente la timbra de inmediato vía FacturApi.
 *
 * Estado y submit viven en `useNotaCreditoDraft` (Power of 10 ≤ 200).
 */
import { useState } from "react";
import { FileMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { formatCurrency } from "@/lib/formatters/numbers";
import type { ConceptoNotaCredito } from "@/features/facturacion/services/notasCredito";
import { NotaCreditoCamposFiscales } from "./detalle/NotaCreditoCamposFiscales";
import { NotaCreditoConceptosEditor } from "./detalle/NotaCreditoConceptosEditor";
import { NotaCreditoAtajos } from "./detalle/NotaCreditoAtajos";
import { NotaCreditoResumen } from "./detalle/NotaCreditoResumen";
import { FaltantesHint } from "@/components/shared/FaltantesHint";
import { useNotaCreditoDraft, makeConcepto } from "../hooks/useNotaCreditoDraft";
import { useAmbienteEmision } from "../hooks/useAmbienteEmision";
import { AmbienteBadge } from "./AmbienteBadge";
import { DialogConfirmarTimbradoRapido } from "./DialogConfirmarTimbradoRapido";
import type { MonedaNotaCredito as Moneda } from "@/features/facturacion/types";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  facturaId: string;
  facturaNumero: string;
  monedaFactura: Moneda;
  tipoCambioFactura: number;
  saldoFactura: number;
  uuidFacturaOriginal: string | null;
  /** B-24: fecha de emisión de la factura original (cota inferior de la NC). */
  fechaFactura?: string | null;
  /** Conceptos sugeridos desde la factura original (snapshot). */
  conceptosSugeridos?: ConceptoNotaCredito[];
  cuadreAgrupado?: boolean;
  /** Hay cobros vigentes (REP no cancelado) en la factura. */
  facturaCobrada?: boolean;
  /** Forma de pago SAT del cobro vigente más reciente. */
  formaPagoCobro?: string | null;
  clienteNombre?: string | null;
  rfcCliente?: string | null;
  organizationId?: string | null;
}

export function DialogCrearNotaCredito(props: Props) {
  const s = useNotaCreditoDraft(props);
  const [confirmarTimbrar, setConfirmarTimbrar] = useState(false);
  const {
    open, onOpenChange, facturaNumero, monedaFactura, saldoFactura, fechaFactura,
    uuidFacturaOriginal, conceptosSugeridos = [], clienteNombre, rfcCliente, organizationId,
  } = props;
  const { data: ambiente } = useAmbienteEmision(organizationId, open);

  const footer = (
    <div className="flex w-full flex-wrap items-center gap-2">
      {!s.puedeTimbrar && <FaltantesHint items={s.faltantesTimbrar} className="mr-auto" />}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {/* v13.821.7 — Cancelar pasa por el cierre guardado del shell: con
            captura sin guardar pide confirmación en vez de descartar directo. */}
        <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={s.guardando} />
        <Button variant="secondary" onClick={() => s.handleSubmit(false)} disabled={!s.puedeGuardar || s.guardando}>
          Guardar borrador
        </Button>
        <Button onClick={() => setConfirmarTimbrar(true)} disabled={!s.puedeTimbrar || s.guardando}>
          {s.guardando ? "Procesando…" : "Guardar y timbrar"}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <FormDialogShell
        open={open}
        onOpenChange={(next) => {
          if (!next && s.guardando) return;
          if (!next) setConfirmarTimbrar(false);
          onOpenChange(next);
        }}
        icon={FileMinus}
        title={`Nueva nota de crédito · ${facturaNumero}`}
        description={
          <>
            Saldo de la factura:{" "}
            <strong className="tabular-nums">{formatCurrency(saldoFactura, monedaFactura)}</strong>
          </>
        }
        headerAside={<AmbienteBadge ambiente={ambiente} size="sm" />}
        size="lg"
        footer={footer}
        busy={s.guardando}
        // YG-04: con descripción o conceptos capturados, cerrar pide confirmación.
        isDirty={s.isDirty}
      >
      {s.facturaLiquidada && (
        <Alert variant="destructive">
          <AlertDescription>
            La factura ya está liquidada. No se pueden emitir notas de crédito sobre facturas sin saldo pendiente.
          </AlertDescription>
        </Alert>
      )}

      {s.sinUuid && (
        <Alert variant="destructive">
          <AlertDescription>
            La factura original aún no está timbrada. Puedes guardar el borrador,
            pero no podrás timbrar la NC hasta que la factura tenga UUID fiscal.
          </AlertDescription>
        </Alert>
      )}

      <NotaCreditoAtajos
        saldoFactura={saldoFactura}
        monedaFactura={monedaFactura}
        conceptosSugeridos={conceptosSugeridos}
        onSaldoCompleto={s.aplicarSaldoCompleto}
        onDescuento={s.aplicarDescuento}
        onSeleccion={s.aplicarSeleccion}
      />

      <NotaCreditoConceptosEditor
        conceptos={s.conceptos}
        monedaFactura={monedaFactura}
        onAdd={() => s.setConceptos((p) => [...p, makeConcepto()])}
        onUpdate={(i, patch) =>
          s.setConceptos((prev) => prev.map((c, idx) => (idx === i ? { ...c, ...patch } : c)))
        }
        onRemove={(i) =>
          s.setConceptos((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev))
        }
      />

      <NotaCreditoResumen
        totales={s.totales}
        saldoFactura={saldoFactura}
        saldoRestante={s.saldoRestante}
        monedaFactura={monedaFactura}
        excedeSaldo={s.excedeSaldo}
      />

      <NotaCreditoCamposFiscales
        fechaMinima={fechaFactura}
        fecha={s.fecha} setFecha={s.setFecha}
        motivo={s.motivo} setMotivo={s.setMotivo}
        formaPago={s.formaPago} setFormaPago={s.setFormaPago}
        explicacionFormaPago={s.explicacionFormaPago}
        descripcion={s.descripcion} setDescripcion={s.setDescripcion}
        facturaNumero={facturaNumero}
        uuidFacturaOriginal={uuidFacturaOriginal}
      />
    </FormDialogShell>
    <DialogConfirmarTimbradoRapido
      open={open && confirmarTimbrar}
      onOpenChange={(o) => { if (!o && !s.guardando) setConfirmarTimbrar(false); }}
      titulo={`Confirmar timbrado de nota de crédito · ${facturaNumero}`}
      ambiente={ambiente}
      cliente={clienteNombre ?? `Factura ${facturaNumero}`}
      rfc={rfcCliente}
      total={s.totales.total}
      moneda={monedaFactura}
      isPending={s.guardando}
      onConfirm={async () => {
        setConfirmarTimbrar(false);
        await s.handleSubmit(true);
      }}
    />
    </>
  );
}
