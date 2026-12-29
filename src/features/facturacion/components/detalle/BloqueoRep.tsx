import { Suspense } from "react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { CobroEnTesoreria } from "@/features/tesoreria";
import { formatDate } from "@/lib/formatters";
import type { BloqueoFiscalRep } from "../../services/sustitucionRep";
import type { PagoRow } from "./FacturaPagosTabla";
import { referenciasAbonos } from "../../domain/referenciasAbonos";

type Detalle = BloqueoFiscalRep["detalle"];

export function CompararFechas({ fechas }: { fechas: Detalle["fechas"] }) {
  const valores = [
    ["Emisión en LibreCarga", fechas?.registro],
    ["Emisión en XML", fechas?.xml],
    ["Cobro registrado", fechas?.cobro],
  ];
  return <section className="lc-section space-y-2 text-body-sm" aria-label="Comparar fechas">
    <SectionHeading as="h3">Comparar fechas</SectionHeading>
    <dl className="divide-y">
      {valores.map(([fuente, fecha]) => <div key={fuente} className="flex flex-wrap justify-between gap-x-2 py-2">
        <dt className="text-muted-foreground">{fuente}</dt>
        <dd className="font-medium tabular-nums">{fecha ? formatDate(fecha) : "Por verificar"}</dd>
      </div>)}
    </dl>
    <p>La sustitución queda bloqueada hasta que Contabilidad aclare la fecha de emisión.</p>
  </section>;
}

export function RevisarCobroRep({ pago, folio, motivo }: { pago?: PagoRow; folio: string; motivo?: Detalle }) {
  if (motivo?.codigo === "REP_FECHA_FACTURA") return <CompararFechas fechas={motivo.fechas} />;
  if (!pago?.organization_id || !pago.factura_id) return null;
  // El enlace se construye con el pago de la pantalla y sus permisos, jamás con una URL de un error.
  const referencias = motivo?.codigo === "REP_ORIGEN" ? undefined
    : referenciasAbonos([pago], pago.organization_id, pago.factura_id);
  return <Suspense fallback={<p role="status">Consultando cobro…</p>}>
    <CobroEnTesoreria revision org={pago.organization_id} folio={folio} pago={pago.id} factura={pago.factura_id}
      cuenta={pago.cuenta_bancaria_id} lote={pago.lote_id} referencias={referencias} />
  </Suspense>;
}
