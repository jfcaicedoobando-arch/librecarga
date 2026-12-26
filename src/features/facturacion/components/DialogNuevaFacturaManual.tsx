/** Wizard de factura manual (sin embarque/proforma). v13.315.2: rediseño UI. */
import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogFooterActions } from "@/components/shared/FormDialogFooter";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { CreditoExcesoConfirmDialog } from "./CreditoExcesoConfirmDialog";
import { ClienteFacturaManualFields } from "./ClienteFacturaManualFields";
import { useFacturaManualForm } from "@/features/facturacion/hooks/useFacturaManualForm";
import { useAmbienteEmision } from "@/features/facturacion/hooks/useAmbienteEmision";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { AmbienteBadge } from "./AmbienteBadge";
import { DialogConfirmarTimbradoRapido } from "./DialogConfirmarTimbradoRapido";
import { FacturaManualDatosFiscales } from "./FacturaManualDatosFiscales";
import { FaltantesHint } from "@/components/shared/FaltantesHint";
import { FacturaManualConceptosTable } from "./FacturaManualConceptosTable";
import { calcularTotalesConceptos } from "@/features/facturacion/utils/totalesConceptos";
import { formatCurrency } from "@/lib/formatters";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

function etiquetaTotalFiscal(evaluando: boolean, error: boolean, total: number, moneda: string) {
  if (evaluando) return "Calculando…";
  return error ? "Por confirmar" : formatCurrency(total, moneda);
}

function ResumenTotalesManual({
  subtotal, iva, total, moneda, retIsr, retIva, evaluando, error, totalCero,
}: {
  subtotal: number; iva: number; total: number; moneda: string;
  retIsr?: number | null; retIva?: number | null;
  evaluando: boolean; error: boolean; totalCero: boolean;
}) {
  return (
    <div className="rounded-lg bg-primary text-primary-foreground p-6 shadow-raised flex flex-col justify-center gap-3">
      <div className="flex justify-between text-body opacity-80">
        <span>Subtotal</span>
        <span className="tabular-nums">{formatCurrency(subtotal, moneda)}</span>
      </div>
      <div className="flex justify-between text-body opacity-80">
        {/* P2-IVA: los renglones pueden llevar tratamientos distintos (16%, 8%,
            tasa 0%, exento, no objeto): el pie no afirma una sola tasa. */}
        <span>IVA total</span>
        <span className="tabular-nums">{formatCurrency(iva, moneda)}</span>
      </div>
      {!!retIsr && <div className="flex justify-between text-body opacity-80">
        <span>ISR retenido</span><span className="tabular-nums">{formatCurrency(retIsr, moneda)}</span>
      </div>}
      {!!retIva && <div className="flex justify-between text-body opacity-80">
        <span>IVA retenido</span><span className="tabular-nums">{formatCurrency(retIva, moneda)}</span>
      </div>}
      <div className="pt-3 border-t border-primary-foreground/20 flex justify-between items-baseline">
        <span className="text-section font-medium">Total</span>
        <span className="text-kpi tabular-nums">{etiquetaTotalFiscal(evaluando, error, total, moneda)}</span>
      </div>
      {totalCero && <p className="text-body-sm">El total debe ser mayor a cero.</p>}
    </div>
  );
}

export function DialogNuevaFacturaManual({ open, onOpenChange }: Props) {
  const { organizationId } = useOrgActiva();
  const { data: ambiente } = useAmbienteEmision(organizationId, open);
  const [confirmarTimbrar, setConfirmarTimbrar] = useState(false);
  const {
    clientes, consultaClientes, cliente, receptor, clienteIncompleto, onClienteChange,
    fiscal, updateFiscal, tasaIva,
    conceptos, setConceptos,
    notas, setNotas,
    isDirty, reset,
    creditoAlerta, setCreditoAlerta,
    puedeGuardar, puedeTimbrar, faltantesTimbrar, totalCero,
    handleSubmit, onConfirmarExceso, isPending,
    vistaFiscal, evaluandoFiscal,
  } = useFacturaManualForm(open, () => onOpenChange(false));

  const totales = vistaFiscal.data ?? calcularTotalesConceptos(conceptos, tasaIva);
  const handleOpenChange = (next: boolean) => {
    if (!next && isPending) return;
    if (!next) {
      setConfirmarTimbrar(false);
      reset();
    }
    onOpenChange(next);
  };

  const footer = (
    <FormDialogFooterActions
      help={!puedeTimbrar && faltantesTimbrar.length > 0 && <FaltantesHint items={faltantesTimbrar} />}
      cancel={<FormDialogCancelarBoton onCancelar={() => handleOpenChange(false)} disabled={isPending} />}
      secondary={
        <Button type="button" variant="secondary" onClick={() => handleSubmit(false)} disabled={!puedeGuardar || isPending}>
          Guardar borrador
        </Button>
      }
      primary={
        <Button type="button" onClick={() => setConfirmarTimbrar(true)} disabled={!puedeTimbrar || isPending}>
          {isPending ? "Procesando…" : "Crear y timbrar"}
        </Button>
      }
    />
  );

  return (
    <>
    <FormDialogShell
      open={open} onOpenChange={handleOpenChange} icon={FilePlus2}
      title="Nueva factura manual"
      description="Para anticipos, servicios extra o cobros que no provienen de un embarque cerrado. Lo normal es facturar desde una proforma aprobada."
      headerAside={<AmbienteBadge ambiente={ambiente} size="sm" />}
      size="3xl" footer={footer}
      // El concepto vacío inicial no cuenta como captura; Cancelar/X/ESC comparten guarda.
      isDirty={isDirty}
      busy={isPending}
    >
      <div className="space-y-5">
        <ClienteFacturaManualFields
          clientes={clientes}
          consultaClientes={consultaClientes}
          cliente={cliente}
          clienteIncompleto={clienteIncompleto}
          onClienteChange={onClienteChange}
        />

        <FormDialogSection flat title="Datos fiscales">
          <FacturaManualDatosFiscales
            receptor={receptor}
            value={fiscal} onChange={updateFiscal} diasReadonly={!!cliente}
            diasReadonlyReason={cliente ? "Los días de crédito se toman del perfil del cliente. Cámbialos en el detalle del cliente." : undefined}
          />
        </FormDialogSection>

        <FacturaManualConceptosTable
          conceptos={conceptos} moneda={fiscal.moneda} onChange={setConceptos}
        />
        {vistaFiscal.isError && <ErrorStateInline
          title="No se pudo confirmar el cálculo fiscal"
          message="Revisa la configuración fiscal y vuelve a consultar antes de guardar."
          onRetry={() => void vistaFiscal.refetch()}
          retrying={vistaFiscal.isFetching}
        />}

        <div className="grid gap-5 md:grid-cols-2">
          <FormDialogSection flat title="Notas internas">
            <Label htmlFor="factura-manual-notas" className="sr-only">Notas internas</Label>
            <Textarea
              id="factura-manual-notas"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              rows={4}
              placeholder="Añadir notas u observaciones (opcional)…"
              className="resize-none"
            />
          </FormDialogSection>
          <ResumenTotalesManual
            subtotal={totales.subtotal} iva={totales.iva} total={totales.total} moneda={fiscal.moneda}
            retIsr={vistaFiscal.data?.ret_isr} retIva={vistaFiscal.data?.ret_iva}
            evaluando={evaluandoFiscal} error={vistaFiscal.isError} totalCero={totalCero}
          />
        </div>

        <CreditoExcesoConfirmDialog
          alerta={creditoAlerta} clienteNombre={cliente?.nombre}
          onOpenChange={(o) => { if (!o) setCreditoAlerta(null); }}
          onConfirm={onConfirmarExceso}
        />
      </div>
    </FormDialogShell>
    <DialogConfirmarTimbradoRapido
      open={open && confirmarTimbrar}
      onOpenChange={(o) => { if (!o && !isPending) setConfirmarTimbrar(false); }}
      titulo="Confirmar creación y timbrado"
      ambiente={ambiente}
      cliente={cliente?.nombre ?? "Cliente no disponible"}
      rfc={cliente?.rfc}
      total={totales.total}
      moneda={fiscal.moneda}
      isPending={isPending}
      onConfirm={async () => {
        setConfirmarTimbrar(false);
        await handleSubmit(true);
      }}
    />
    </>
  );
}
