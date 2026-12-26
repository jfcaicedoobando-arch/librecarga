import { useRef, useState } from "react";
import { FileCheck2 } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRevisionFiscalCotizacion } from "../../hooks/useRevisionFiscalCotizacion";
import { useVistaFiscalCotizacion } from "../../hooks/wizard/useVistaFiscalCotizacion";
import { usePricingScope } from "../../hooks/wizard/usePricingScope";
import type { SnapshotFiscalCotizacion } from "../../domain/snapshotFiscalCotizacion";
import type { CotizacionRow } from "../../types";
import { ResumenFiscalCotizacion } from "../ResumenFiscalCotizacion";

type Props = { cotizacion: CotizacionRow; fiscal: SnapshotFiscalCotizacion };

export function RevisionFiscalCotizacion(props: Props) {
  const [abierta, setAbierta] = useState(false);
  const disparador = useRef<HTMLButtonElement>(null);
  const cerrar = () => {
    setAbierta(false);
    requestAnimationFrame(() => disparador.current?.focus());
  };
  return (
    <>
      <Button ref={disparador} variant="outline" size="sm" onClick={() => setAbierta(true)}>Revisar ISR RESICO</Button>
      {abierta && <DialogoRevision {...props} cerrar={cerrar} />}
    </>
  );
}

function DialogoRevision({ cotizacion, fiscal, cerrar }: Props & { cerrar: () => void }) {
  const [motivo, setMotivo] = useState("");
  const revision = useRevisionFiscalCotizacion(cotizacion.id);
  const scope = usePricingScope();
  const vigente = useVistaFiscalCotizacion({
    scope, organizationId: cotizacion.organization_id, clienteId: cotizacion.cliente_id,
    cotizacionId: cotizacion.id, conceptos: cotizacion.conceptos_venta,
  });
  const verificado = "bloques" in vigente && scope.organizationId === cotizacion.organization_id;

  return (
    <FormDialogShell
      open
      onOpenChange={(open) => { if (!open && !revision.isPending) cerrar(); }}
      busy={revision.isPending}
      isDirty={motivo.trim().length > 0}
      icon={FileCheck2}
      title="Revisión fiscal de la cotización"
      description="Compara el desglose aprobado con el vigente. La cotización volverá a borrador para autorizar los importes de nuevo."
      size="2xl"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={cerrar} disabled={revision.isPending} />
          <Button
            disabled={!verificado || motivo.trim().length < 10 || revision.isPending}
            loading={revision.isPending}
            onClick={() => revision.mutate(
              { cotizacionId: cotizacion.id, fingerprint: fiscal.conceptos_fingerprint, motivo: motivo.trim() },
              { onSuccess: cerrar },
            )}
          >
            Devolver a borrador
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <SectionHeading as="h3" variant="subsection">Desglose aprobado</SectionHeading>
          <ResumenFiscalCotizacion {...fiscal} />
        </div>
        <div className="space-y-2">
          <SectionHeading as="h3" variant="subsection">Evaluación vigente</SectionHeading>
          {verificado ? <ResumenFiscalCotizacion {...vigente} /> : (
            <ResumenFiscalCotizacion estado={vigente.estado === "cargando" ? "cargando" : "error"} />
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="motivo-revision-isr">Motivo de la revisión (mínimo 10 caracteres)</Label>
          <Textarea id="motivo-revision-isr" value={motivo} disabled={revision.isPending} onChange={(event) => setMotivo(event.target.value)} />
        </div>
      </div>
    </FormDialogShell>
  );
}
