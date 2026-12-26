import { ArrowLeft, ArrowRight, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import type { useDialogGenerarProformaController } from "../../hooks/useDialogGenerarProformaController";

type Controller = ReturnType<typeof useDialogGenerarProformaController>;

export function ProformaDialogFooter({ c, onClose }: { c: Controller; onClose: () => void }) {
  if (c.paso === "seleccion") return <>
    <FormDialogCancelarBoton onCancelar={onClose} />
    <Button onClick={() => c.setPaso("confirmacion")} disabled={c.totalSeleccionados === 0 || c.pendientesIva.length > 0}>
      Revisar Proforma <ArrowRight className="h-4 w-4 ml-2" />
    </Button>
  </>;
  return <>
    {c.creada ? (
      <FormDialogCancelarBoton onCancelar={onClose} disabled={c.isPending}>
        Cerrar
      </FormDialogCancelarBoton>
    ) : (
      <Button variant="outline" onClick={() => c.setPaso("seleccion")} disabled={c.isPending}>
        <ArrowLeft className="h-4 w-4 mr-2" /> Volver
      </Button>
    )}
    <Button onClick={c.handleConfirmar} disabled={c.isPending || (!c.creada && c.pendientesIva.length > 0)} loading={c.isPending}>
      {c.isPending ? "Generando…" : <><FileSpreadsheet className="h-4 w-4 mr-2" /> {c.creada ? "Reintentar descarga del PDF" : "Confirmar y Generar"}</>}
    </Button>
  </>;
}
