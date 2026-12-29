/**
 * Diálogo "Marcar como capturada" del buzón CxP.
 *
 * Contabilidad elige la factura de proveedor (del mismo embarque) que ya
 * capturó a partir del documento; el RPC `capturar_factura_entrante` cierra
 * el documento y hereda el PDF a la factura.
 */
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { formatCurrency } from "@/lib/formatters";
import { formatDate } from "@/lib/formatters/dates";
import { useFacturasVinculablesEntrante } from "@/features/cxp/hooks";
import { etiquetaFacturaVinculable } from "@/features/cxp/services";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  embarqueId: string | null;
  proveedorId?: string | null;
  proveedor?: string | null;
  expediente?: string | null;
  nombreArchivo?: string | null;
  pendiente: boolean;
  onConfirm: (facturaId: string) => Promise<void> | void;
}

function alcance({ proveedorId, proveedor, expediente }: Pick<Props, "proveedorId" | "proveedor" | "expediente">) {
  const embarque = expediente || "este embarque";
  return proveedorId ? `de ${proveedor || "este proveedor"} en ${embarque}` : `en ${embarque}`;
}

export function MarcarCapturadaDialog({
  open, onOpenChange, embarqueId, proveedorId, proveedor, expediente, nombreArchivo, pendiente, onConfirm,
}: Props) {
  const [facturaId, setFacturaId] = useState("");
  const filtro = alcance({ proveedorId, proveedor, expediente });
  const { data: candidatas = [], isLoading, isError, isFetching, refetch } = useFacturasVinculablesEntrante(embarqueId, open, proveedorId);

  useEffect(() => { if (!open) setFacturaId(""); }, [open]);

  const candidatasDisponibles = !isLoading && !isError;
  const puedeConfirmar = candidatasDisponibles && !pendiente && candidatas.some((f) => f.id === facturaId);

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={Boolean(facturaId)}
      busy={pendiente}
      icon={CheckCircle2}
      title="Marcar documento como capturado"
      description={
        nombreArchivo
          ? `Vincula “${nombreArchivo}” con la factura de proveedor que capturaste.`
          : "Vincula el documento con la factura de proveedor que capturaste."
      }
      size="md"
      footer={(
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={pendiente} />
          <Button
            disabled={!puedeConfirmar}
            loading={pendiente}
            onClick={async () => { await onConfirm(facturaId); }}
          >
            {pendiente ? "Guardando…" : "Marcar como capturada"}
          </Button>
        </>
      )}
    >
      <FormDialogSection title="Factura de proveedor" cols={1}>
        {isLoading && <Skeleton className="h-10 w-full" />}

        {isError && (
          <ErrorStateInline title="No se pudieron consultar las facturas del embarque"
            message="Reintenta para consultar las facturas que ya se capturaron."
            onRetry={() => void refetch()} retrying={isFetching} />
        )}

        {candidatasDisponibles && candidatas.length === 0 && (
          <Alert variant="warning">
            <AlertDescription className="text-body-sm">
              No hay facturas vigentes {filtro}.
              {" "}Busca el folio en <strong>Compras › Facturas</strong>. Si ya existe en otro embarque,
              revisa la asignación antes de capturar de nuevo.
            </AlertDescription>
          </Alert>
        )}

        {candidatasDisponibles && candidatas.length > 0 && (
          <div className="space-y-2">
            <Label htmlFor="factura-vinculable">Selecciona la factura capturada</Label>
            <Select value={facturaId} onValueChange={setFacturaId} disabled={pendiente}>
              <SelectTrigger id="factura-vinculable" className="h-auto min-h-11">
                <span className="whitespace-normal" style={{ WebkitLineClamp: "unset" }}>
                  <SelectValue placeholder="Elige una factura del embarque" />
                </span>
              </SelectTrigger>
              <SelectContent style={{ maxWidth: "min(90vw, var(--radix-select-trigger-width))" }}>
                {candidatas.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    <span className="block whitespace-normal text-left tabular-nums [overflow-wrap:anywhere]">
                      {etiquetaFacturaVinculable(f)} · {formatCurrency(f.total, f.moneda)}
                      {f.fecha_emision ? ` · ${formatDate(f.fecha_emision)}` : ""}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-label text-muted-foreground">
              Solo se muestran facturas vigentes {filtro}.
            </p>
          </div>
        )}
      </FormDialogSection>
    </FormDialogShell>
  );
}
