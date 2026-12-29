import { tieneSaldoMonetario } from "@/lib/financial/toleranciaPago";
/**
 * FacturaResumenCard — "Datos generales" del CFDI (bloque operativo).
 * v13.308.16: los campos fiscales (Uso CFDI / Forma / Método de pago)
 * se movieron a `FacturaTimbradoCard` para separar operativo de fiscal;
 * aquí quedan fechas, crédito, tipo de cambio, referencia BL y notas.
 * v13.351: semáforo de mora (mismo criterio que `BandejaVencidas`) y botón
 * "Enviar recordatorio" reutilizando el flujo de Cobranza.
 */
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { Mail } from "lucide-react";
import { formatDate, formatTipoCambio } from "@/lib/formatters";
import type { FacturaDetalle } from "@/features/facturacion/hooks";
import { agingVencidoBucket } from "@/features/facturacion/utils/aging";
import { calcularDiasVencidoFactura, puedeEnviarRecordatorio } from "@/features/facturacion/domain/facturaAging";

interface Props {
  factura: FacturaDetalle;
  saldo?: number;
  estaCancelada?: boolean;
  canEnviarRecordatorio?: boolean;
  onEnviarRecordatorio?: () => void;
}

export function FacturaResumenCard({
  factura, saldo = 0, estaCancelada = false, canEnviarRecordatorio = false, onEnviarRecordatorio,
}: Props) {
  const mostrarRecordatorio =
    canEnviarRecordatorio &&
    !!onEnviarRecordatorio &&
    puedeEnviarRecordatorio({
      saldo,
      estaCancelada,
      esBorrador: factura.estado === "Borrador",
      uuidFiscal: factura.uuid_fiscal,
    });

  return (
    <section className="lc-section space-y-3">
      <header className="flex flex-wrap gap-y-2 flex-row items-center justify-between gap-2">
        <SectionHeading className="[&_h2>span]:whitespace-normal">Datos generales</SectionHeading>
        {mostrarRecordatorio && (
          <Button variant="outline" size="sm" onClick={onEnviarRecordatorio}>
            <Mail className="h-4 w-4 mr-1.5" />
            Enviar recordatorio
          </Button>
        )}
      </header>
      <div className="space-y-4">
        <div className="lc-facts">
          <Field label="Emisión" value={factura.fecha_emision ? formatDate(factura.fecha_emision) : "—"} />
          <Field
            label="Vencimiento"
            value={
              <VencimientoValor
                fecha={factura.fecha_vencimiento}
                saldo={saldo}
                estaCancelada={estaCancelada}
              />
            }
          />
          <Field label="Días de crédito" value={String(factura.dias_credito ?? 0)} />
          {factura.moneda !== "MXN" ? (
            <Field label="Tipo de cambio" value={formatTipoCambio(Number(factura.tipo_cambio))} />
          ) : (
            <Field label="Moneda" value={factura.moneda} />
          )}
          {factura.referencia_bl && <Field label="Referencia BL" mono value={factura.referencia_bl} />}
        </div>

        {factura.notas && (
          <div className="border-t pt-4">
            <p className="text-overline font-medium mb-1">Notas</p>
            <p className="text-body whitespace-pre-wrap">{factura.notas}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function Field({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-overline font-medium">{label}</p>
      <div className={`text-body font-medium truncate ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  );
}

/** Semáforo de mora (mismo criterio que la bandeja de vencidas). */
function BadgeMora({ dias }: { dias: number }) {
  const bucket = agingVencidoBucket(dias);
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-body-sm font-semibold tabular-nums whitespace-nowrap ${bucket.className}`}
      aria-label={bucket.ariaLabel}
    >
      {bucket.label}
    </span>
  );
}

/** Fecha de vencimiento + semáforo de mora si la factura sigue con saldo. */
function VencimientoValor(
  { fecha, saldo, estaCancelada }: { fecha?: string | null; saldo: number; estaCancelada: boolean },
) {
  const dias = calcularDiasVencidoFactura(fecha);
  const mostrarMora = dias !== null && dias > 0 && tieneSaldoMonetario(saldo) && !estaCancelada;
  return (
    <span className="inline-flex items-center gap-1.5">
      {fecha ? formatDate(fecha) : "—"}
      {mostrarMora && <BadgeMora dias={dias} />}
    </span>
  );
}
