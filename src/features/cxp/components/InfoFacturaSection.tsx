/**
 * Sección "Proveedor y datos fiscales" de la factura de proveedor (lectura).
 * v13.350.0 — Los adjuntos del CFDI se movieron a la pestaña "Documentos"
 * (`DocumentosProveedorSection`) para dar paridad con facturas emitidas.
 */
import { facturaProveedorConSaldo } from "@/features/cxp/services/estadoFacturaProveedor";
import { Building2 } from "lucide-react";
import { useLocation } from "react-router";
import { DocumentoSectionTitle } from "@/components/shared/documento/DocumentoSectionTitle";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useVerificarUuidSat } from "@/features/cxp/hooks/useVerificarUuidSat";
import { ProgramacionPagoRow } from "@/features/cxp/components/ProgramacionPagoRow";
import { CanceladaBanner } from "./InfoFacturaSection.parts";
import { formatFechaHora } from "@/lib/formatters";
import {
  FechasCreditoBlock, DesgloseFiscalBlock, ReferenciasFiscalesBlock,
} from "./InfoFacturaSection.blocks";
import type { FacturaCxP } from "@/features/cxp/services";

interface Props {
  factura: FacturaCxP;
  /** Se conserva por compatibilidad: la edición vive en otras pestañas. */
  canEdit?: boolean;
}

export function InfoFacturaSection({ factura: f }: Props) {
  const location = useLocation();
  const verificar = useVerificarUuidSat();
  const estaCancelada = f.estado === "Cancelada";
  const verifDate = f.uuid_verificado_fecha
    ? formatFechaHora(f.uuid_verificado_fecha)
    : null;


  return (
    <section className="space-y-4">
      <DocumentoSectionTitle
        title="Proveedor y datos fiscales"
        icon={<Building2 className="h-4 w-4" />}
      />

      {estaCancelada && (
        <CanceladaBanner fecha={f.fecha_cancelacion} motivo={f.motivo_cancelacion} />
      )}

      <FechasCreditoBlock f={f} />
      <DesgloseFiscalBlock f={f} />
      <ReferenciasFiscalesBlock
        f={f}
        verifDate={verifDate}
        isVerifying={verificar.isPending}
        onVerify={() => verificar.mutate(f.id)}
      />

      <div className="space-y-2 pt-2">
        <SectionHeading as="h3" variant="subsection">Programación de pago</SectionHeading>
        <ProgramacionPagoRow
          facturaId={f.id}
          fechaProgramada={f.fecha_programada_pago}
          yaSaldada={!facturaProveedorConSaldo(f)}
          autoFocus={location.hash === "#programacion-pago"}
        />
      </div>

      {f.notas && (
        <div className="space-y-2">
          <SectionHeading as="h3" variant="subsection">Notas</SectionHeading>
          <p className="text-body text-foreground whitespace-pre-wrap rounded-md border bg-muted/30 p-3">
            {f.notas}
          </p>
        </div>
      )}
    </section>
  );
}
