/**
 * Desglose comparable de importes en el modal "Aplicar anticipo a esta factura":
 * a la izquierda la factura (subtotal → saldo por pagar), a la derecha el anticipo
 * y el saldo estimado después de aplicar.
 */
import { formatCurrency } from "@/lib/formatters";
import {
  calcularSaldoDespuesDeAplicar,
  type SaldoDespuesResultado,
} from "@/features/anticipos-proveedor/domain/saldoDespuesDeAplicar";
import type { TcDofMxn } from "@/features/anticipos-proveedor/domain/topeAplicacionAnticipo";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";
import { SectionHeading } from "@/components/shared/SectionHeading";

export interface ImportesFactura {
  subtotal: number;
  iva: number;
  ieps: number;
  retenciones: number;
  total: number;
  pagado: number;
  notasCredito: number;
  saldo: number;
  moneda: string;
}

interface Props {
  factura: ImportesFactura;
  anticipo: AnticipoProveedorRow | null;
  montoAplicar: number;
  /** Paridades DOF de la fecha de aplicación (MNY P2.4: sin ellas no se estima). */
  tc?: TcDofMxn | null;
}

function Renglon(
  { label, valor, moneda, destacado, negativo }:
  { label: string; valor: number; moneda: string; destacado?: boolean; negativo?: boolean },
) {
  return (
    <div
      className={
        destacado
          ? "flex items-baseline justify-between gap-3 border-t border-border pt-2 mt-1 text-body-sm font-semibold text-foreground"
          : "flex items-baseline justify-between gap-3 text-body-sm text-muted-foreground"
      }
    >
      <span>{label}</span>
      <span className={destacado ? "tabular-nums" : "tabular-nums text-foreground"}>
        {negativo && valor > 0 ? "−" : ""}
        {formatCurrency(Math.abs(valor), moneda)}
      </span>
    </div>
  );
}

/** Notas del cruce de monedas y del excedente (extraído por complejidad). */
function NotasAplicacion(
  { res, moneda, monedaAnticipo, montoAplicar }:
  {
    res: SaldoDespuesResultado;
    moneda: string;
    monedaAnticipo: string;
    montoAplicar: number;
  },
) {
  if (res.sinTipoCambio) {
    return (
      <p className="text-label text-warning">
        El anticipo está en {monedaAnticipo} y la factura en {moneda}: sin tipo de cambio oficial
        de la fecha de aplicación no se puede estimar el saldo restante.
      </p>
    );
  }
  if (res.excedente > 0) {
    return (
      <p className="text-label text-warning">
        El monto excede el saldo por pagar en {formatCurrency(res.excedente, moneda)}.
      </p>
    );
  }
  if (res.estimado) {
    return (
      <p className="text-label text-muted-foreground">
        El anticipo está en {monedaAnticipo} y la factura en {moneda}: el equivalente mostrado
        ({formatCurrency(res.montoEnMonedaFactura ?? 0, moneda)}) usa el tipo de cambio oficial de
        la fecha de aplicación, igual que el servidor.
      </p>
    );
  }
  if (res.quedaCubierta && montoAplicar > 0) {
    return <p className="text-label text-muted-foreground">La factura queda totalmente cubierta.</p>;
  }
  return null;
}

export function AplicarAnticipoResumen({ factura, anticipo, montoAplicar, tc }: Props) {
  const m = factura.moneda;
  const res = calcularSaldoDespuesDeAplicar({
    saldoFactura: factura.saldo,
    montoAplicar,
    monedaFactura: m,
    monedaAnticipo: anticipo?.moneda ?? m,
    tc,
  });

  return (
    <div className="md:col-span-2 grid gap-6 md:grid-cols-2">
      <section className="space-y-1.5">
        <SectionHeading as="h3" variant="overline">
          Esta factura
        </SectionHeading>
        <Renglon label="Subtotal" valor={factura.subtotal} moneda={m} />
        <Renglon label="IVA" valor={factura.iva} moneda={m} />
        {factura.ieps > 0 && <Renglon label="IEPS" valor={factura.ieps} moneda={m} />}
        {factura.retenciones > 0 && (
          <Renglon label="Retenciones" valor={factura.retenciones} moneda={m} negativo />
        )}
        <Renglon label="Total de la factura" valor={factura.total} moneda={m} destacado />
        <Renglon label="Ya pagado" valor={factura.pagado} moneda={m} negativo />
        {factura.notasCredito > 0 && (
          <Renglon label="Notas de crédito" valor={factura.notasCredito} moneda={m} negativo />
        )}
        <Renglon label="Saldo por pagar" valor={factura.saldo} moneda={m} destacado />
        <p className="text-label text-muted-foreground">
          El saldo por pagar ya incluye IVA y está neto de retenciones, pagos y notas de crédito.
        </p>
      </section>

      <section className="space-y-1.5 border-t pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
        <SectionHeading as="h3" variant="overline">
          Anticipo seleccionado
        </SectionHeading>
        {anticipo ? (
          <>
            <Renglon label="Monto del anticipo" valor={Number(anticipo.monto)} moneda={anticipo.moneda} />
            <Renglon label="Ya aplicado a otras facturas" valor={anticipo.aplicado} moneda={anticipo.moneda} negativo />
            <Renglon label="Disponible" valor={anticipo.disponible} moneda={anticipo.moneda} destacado />
            <Renglon label="Se va a aplicar" valor={montoAplicar > 0 ? montoAplicar : 0} moneda={anticipo.moneda} />
            {res.saldoRestante === null ? (
              <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2 mt-1 text-body-sm font-semibold text-foreground">
                <span>Saldo después de aplicar</span>
                <span className="tabular-nums">—</span>
              </div>
            ) : (
              <Renglon
                label={res.estimado ? "Saldo estimado después" : "Saldo después de aplicar"}
                valor={res.saldoRestante}
                moneda={m}
                destacado
              />
            )}
            <NotasAplicacion
              res={res}
              moneda={m}
              monedaAnticipo={anticipo.moneda}
              montoAplicar={montoAplicar}
            />

          </>
        ) : (
          <p className="text-body-sm text-muted-foreground">Selecciona un anticipo para ver el desglose.</p>
        )}
      </section>
    </div>
  );
}
