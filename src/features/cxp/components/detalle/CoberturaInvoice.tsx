import { AlertCircle, AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatFechaDia, formatTipoCambio } from "@/lib/formatters";
import { useCoberturaInvoice } from "../../hooks/useExpedienteInvoice";
import type { FacturaCxP } from "../../types/proveedorFacturas";

export function CoberturaInvoice({ factura, org }: { factura: FacturaCxP; org: string }) {
  const q = useCoberturaInvoice(factura.id, org);
  const tasa = factura.moneda === "USD" && factura.tipo_cambio_usd > 0 ? factura.tipo_cambio_usd : null;
  return (
    <section aria-label="Control de invoice" className="space-y-2 rounded-md border p-3 text-body-sm">
      <p className="font-medium">{factura.proveedor_nombre} · {factura.folio_proveedor || "Folio por confirmar"}
        {" · "}{formatCurrency(factura.total, factura.moneda)}</p>
      <p>Emisión {formatFechaDia(factura.fecha_emision)} · {factura.archivo_pdf_url ? "PDF adjunto" : "Falta adjuntar el PDF"}
        {factura.moneda === "USD" && (tasa ? ` · Tipo de cambio ${formatTipoCambio(tasa)} MXN por USD` : " · Revisa el tipo de cambio")}
      </p>
      <p>Comprueba la referencia del pago. Registra por separado las comisiones bancarias y diferencias de cambio.</p>
      <SectionHeading as="h3" variant="subsection">Costo estimado del embarque</SectionHeading>
      {q.isPending && <p role="status">Comparando conceptos…</p>}
      {q.isError && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden />
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>No se pudo comprobar la cobertura.</span>
            <Button variant="link" size="sm" className="h-auto p-0 underline" type="button" onClick={() => void q.refetch()}>
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {q.data?.length === 0 && <p>Sin concepto vinculado. Si hubo una provisión, revisa su asignación en CxP.
        Para gastos anteriores a LibreCarga, coteja la póliza previa en LibrePaq.</p>}
      {q.data?.map((x, i) => (
        <div key={x.source} className="border-t pt-2">
          Concepto {i + 1} · {x.currency}
          {x.review || x.original == null || x.covered == null || x.remaining == null
            ? (
              <Alert variant="warning" className="mt-1">
                <AlertTriangle className="size-4" aria-hidden />
                <AlertDescription>Verifica proveedor, importes y paridad antes de aprobar.</AlertDescription>
              </Alert>
            )
            : <p className="tabular-nums">Estimado {formatCurrency(x.original, x.currency)} · Cubierto por facturas aprobadas {formatCurrency(x.covered, x.currency)}
              {" · "}Saldo estimado {formatCurrency(x.remaining, x.currency)}</p>}
        </div>
      ))}
      {!!q.data?.length && <p>El saldo es la parte del estimado aún sin facturar. Antes de registrar el gasto,
        coteja en LibrePaq la reducción o reversión de la provisión original.</p>}
    </section>
  );
}
