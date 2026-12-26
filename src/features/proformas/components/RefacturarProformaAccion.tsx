/**
 * Aviso + acción «Refacturar desde esta proforma» cuando su factura fue
 * cancelada. Cancela la anterior y abre el formulario de la nueva.
 */
import { useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { useFacturaCanceladaDeProforma, useRefacturarProforma } from "../hooks/useRefacturarProforma";

interface Props {
  proformaId: string;
  numero: string;
  habilitada: boolean;
}

export function RefacturarProformaAccion({ proformaId, numero, habilitada }: Props) {
  const { data: facturaNum, isError, isFetching, refetch } = useFacturaCanceladaDeProforma(proformaId, habilitada);
  if (!habilitada) return null;
  if (isError) return (
    <ErrorStateInline
      title="No se pudo verificar si la proforma se puede refacturar"
      message="Reintenta para consultar el estado de la factura vinculada."
      onRetry={() => void refetch()}
      retrying={isFetching}
    />
  );
  if (!facturaNum) return null;
  return <AvisoRefacturar proformaId={proformaId} numero={numero} facturaNum={facturaNum} />;
}

function AvisoRefacturar({ proformaId, numero, facturaNum }: {
  proformaId: string; numero: string; facturaNum: string;
}) {
  const [open, setOpen] = useState(false);
  const mutation = useRefacturarProforma(proformaId, () => setOpen(false));

  return (
    <Alert variant="warning">
      <AlertTriangle className="h-4 w-4" aria-hidden />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm">
          La factura {facturaNum} de esta proforma fue cancelada. Puedes crear una proforma nueva
          con los mismos conceptos para emitir la factura corregida.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden /> Refacturar desde esta proforma
        </Button>
      </AlertDescription>
      <ConfirmActionDialog
        open={open}
        onOpenChange={setOpen}
        variant="destructive"
        title={`Refacturar ${numero}`}
        description={`${numero} pasará a Cancelada y se conservará como historial de la factura ${facturaNum}. Se abrirá el formulario con sus conceptos para revisarlos antes de crear la nueva proforma, que deberá aprobarse normalmente. Si cierras el formulario, la anterior seguirá cancelada y sus conceptos quedarán disponibles en el embarque.`}
        confirmLabel="Cancelar anterior y abrir nueva proforma"
        cancelLabel="Cancelar"
        isPending={mutation.isPending}
        onConfirm={() => mutation.mutate()}
      />
    </Alert>
  );
}
