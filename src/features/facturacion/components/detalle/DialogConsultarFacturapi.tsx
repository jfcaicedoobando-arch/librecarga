/**
 * DialogConsultarFacturapi — muestra un diagnóstico lado-a-lado del estado
 * de la factura en FacturApi vs. en Libre Carga. Útil cuando el SAT rechaza
 * la cancelación pero el portal FacturApi la marca como válida.
 */
import { useEffect } from "react";
import { AlertCircle, RefreshCw, ExternalLink, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useConsultarFacturapi } from "@/features/facturacion/hooks/useConsultarFacturapi";
import { DialogConsultarFacturapiResult } from "./DialogConsultarFacturapiResult";
import { getErrorMessage } from "@/lib/errors";

interface Props {
  facturaId: string | null;
  numero: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

export function DialogConsultarFacturapi({ facturaId, numero, open, onOpenChange }: Props) {
  const { mutate, reset, data, isPending, isError, error } = useConsultarFacturapi(facturaId);

  useEffect(() => {
    if (open && facturaId) mutate();
    if (!open) reset();
  }, [open, facturaId, mutate, reset]);

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Activity}
      title={`Estatus en FacturApi · ${numero}`}
      description="Consulta en vivo el XML de la factura y de cada REP timbrado, además del estatus en el SAT. Si hay diferencias con la base de datos, se reconcilian automáticamente."
      size="3xl"
      busy={isPending}
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => mutate()}
            disabled={isPending || !facturaId}
            loading={isPending}
          >
            {!isPending && <RefreshCw className="size-4 mr-1" />} Volver a consultar
          </Button>
          {data?.remoto.uuid && (
            <Button asChild variant="outline" size="sm">
              <a
                href={`https://www.facturapi.io/dashboard/invoices?q=${encodeURIComponent(data.remoto.uuid)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="size-4 mr-1" /> Abrir en FacturApi
              </a>
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button>
        </>
      }
    >
      {isPending && (
        <div className="flex items-center gap-2 py-8 text-body-sm text-muted-foreground justify-center">
          <RefreshCw className="size-4 animate-spin" />
          Verificando XML de la factura, REPs y estatus en el SAT…
        </div>
      )}

      {isError && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{error ? getErrorMessage(error) : "No se pudo consultar el estatus en FacturApi."}</AlertDescription>
        </Alert>
      )}

      {data && <DialogConsultarFacturapiResult data={data} facturaId={facturaId} />}
    </FormDialogShell>
  );
}
