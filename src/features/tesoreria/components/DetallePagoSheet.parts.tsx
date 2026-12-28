/** Bloques del detalle del pago y su movimiento bancario en Tesorería. */
import { EstadoPagoBancario } from "./EstadoVinculoMovimiento";
import { Button } from "@/components/ui/button";
import { estadoRepCanonico } from "../domain/libroPagos";
import { Link } from "react-router";
import { Landmark } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatCurrency, formatDate, formatTipoCambio } from "@/lib/formatters";
import {
  TIPO_PAGO_DETALLE_LABELS, esDineroRecibido,
  type MovimientoConciliado, type PagoDetalleEncabezado,
} from "@/features/tesoreria/domain/pagoDetalle";
import { MovimientoAusente, MovimientoAjusteHistorico } from "@/features/tesoreria/components/DetallePagoSheet.movimiento";
import { ConceptoCobro, NotaPago } from "./ConceptoCobro";
import type { CobroVigente } from "../domain/cobroVigente";

/**
 * El banco guarda el importe en la moneda de la cuenta; sólo la conocemos con
 * certeza cuando el movimiento y el pago comparten cuenta bancaria.
 */
function monedaDelMovimiento(
  movimiento: MovimientoConciliado,
  cuentaBancariaPagoId: string | null,
  monedaCuentaPago: string | null,
): string {
  const mismaCuenta =
    !!movimiento.cuenta_bancaria_id && movimiento.cuenta_bancaria_id === cuentaBancariaPagoId;
  return mismaCuenta && monedaCuentaPago ? monedaCuentaPago : "MXN";
}

function Dato({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="text-overline text-muted-foreground">{label}</p>
      <div className="min-w-0 break-words text-body">{children}</div>
    </div>
  );
}

/** Los ajustes muestran su importe sin presentarlo como entrada o salida. */
function presentacionPago(pago: PagoDetalleEncabezado) {
  if (pago.es_ajuste) return { tipo: "Ajuste no monetario", importe: "Importe ajustado", color: "text-foreground" };
  if (pago.tipo === "cobro" && estadoRepCanonico(pago.estado_rep) === "Cancelado") {
    return { tipo: "Cobro histórico", importe: "Importe excluido del total", color: "text-foreground" };
  }
  const esCobro = esDineroRecibido(pago.tipo);
  return { tipo: TIPO_PAGO_DETALLE_LABELS[pago.tipo], importe: esCobro ? "Dinero recibido" : "Dinero pagado",
    color: esCobro ? "text-success" : "text-destructive" };
}

function etiquetaImporte(pago: PagoDetalleEncabezado, importe: string) {
  return pago.tipo === "lote_cobro" ? "Importe original del lote" : importe;
}

function EstadoComplemento({ pago }: { pago: PagoDetalleEncabezado }) {
  if (pago.tipo !== "cobro" || pago.es_ajuste) return null;
  return <Dato label="REP">{[pago.folio_rep, estadoRepCanonico(pago.estado_rep)].filter(Boolean).join(" · ")}</Dato>;
}

export function BloquePago({ pago }: { pago: PagoDetalleEncabezado }) {
  const presentacion = presentacionPago(pago);
  const esCliente = ["cobro", "lote_cobro"].includes(pago.tipo);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{presentacion.tipo}</Badge>
        {pago.estado ? (
          pago.tipo === "anticipo"
            ? <StatusBadge domain="anticipo_proveedor" status={pago.estado} />
            : <Badge variant="outline">{pago.estado}</Badge>
        ) : null}
      </div>
      <div className="rounded-md border p-3">
        <p className="text-overline text-muted-foreground">
          {etiquetaImporte(pago, presentacion.importe)}
        </p>
        <p className={`text-kpi tabular-nums ${presentacion.color}`}>
          {formatCurrency(pago.monto, pago.moneda)}
        </p>
        {!pago.es_ajuste && pago.moneda !== "MXN" ? (
          // MNY-P2.3: sin T/C registrado no se muestra "TC 1.0000" ni un
          // equivalente en pesos inventado.
          pago.tipo_cambio && pago.monto_mxn != null ? (
            <p className="text-body-sm tabular-nums text-muted-foreground">
              Equivale a {formatCurrency(pago.monto_mxn, "MXN")} (TC {formatTipoCambio(pago.tipo_cambio)})
            </p>
          ) : (
            <p className="text-body-sm text-warning">
              Sin T/C registrado: no se puede calcular el equivalente en pesos.
            </p>
          )
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3">

        <Dato label="Fecha"><span className="tabular-nums">{formatDate(pago.fecha)}</span></Dato>
        <Dato label={esCliente ? "Cliente" : "Proveedor"}>{pago.contraparte ?? "—"}</Dato>
        <Dato label="Método">{pago.metodo_pago ?? "—"}</Dato>
        {pago.referencia?.trim() && <Dato label="Referencia"><span className="font-mono">{pago.referencia}</span></Dato>}
        <EstadoComplemento pago={pago} />
        <Dato label="Cuenta bancaria">{pago.cuenta_alias ?? "—"}</Dato>
        {pago.saldo_disponible != null ? (
          <Dato label="Saldo del anticipo">
            <span className="tabular-nums">{formatCurrency(pago.saldo_disponible, pago.moneda)}</span>
          </Dato>
        ) : pago.diferencia_cambiaria_mxn !== 0 && (
          <Dato label="Diferencia cambiaria">
            <span className="tabular-nums">{formatCurrency(pago.diferencia_cambiaria_mxn, "MXN")}</span>
          </Dato>
        )}
      </div>
      {pago.notas ? <Dato label="Notas"><NotaPago notas={pago.notas} /></Dato> : null}
    </section>
  );
}

export function BloqueMovimiento({
  movimiento,
  cobro,
  cerrar,
  volverAlAuxiliar,
  cuentaId,
  monedaCuentaPago = null,
  cuentaBancariaPagoId = null,
  metodoPago = null,
  esAjuste,
}: {
  movimiento: MovimientoConciliado | null;
  cobro?: CobroVigente;
  cerrar?: () => void;
  volverAlAuxiliar?: () => void;
  cuentaId: string | null;
  /** Moneda del pago: sólo se usa si el movimiento es de la misma cuenta bancaria. */
  monedaCuentaPago?: string | null;
  cuentaBancariaPagoId?: string | null;
  /** MNY-P2.2: en efectivo no se espera movimiento bancario. */
  metodoPago?: string | null;
  /** Ajuste de saldo documental sin flujo de caja. */
  esAjuste?: boolean;
}) {
  if (!movimiento) {
    return (
      <section className="space-y-2">
        <SectionHeading as="h3" variant="subsection">Movimiento bancario</SectionHeading>
        <MovimientoAusente metodoPago={metodoPago} esAjuste={esAjuste} />
      </section>
    );
  }

  if (esAjuste) {
    return <MovimientoAjusteHistorico movimiento={movimiento} cuentaId={cuentaId}
      moneda={monedaDelMovimiento(movimiento, cuentaBancariaPagoId, monedaCuentaPago)} />;
  }

  const esCargo = movimiento.cargo > 0;
  const monto = esCargo ? movimiento.cargo : movimiento.abono;
  const monedaMovimiento = monedaDelMovimiento(
    movimiento,
    cuentaBancariaPagoId,
    monedaCuentaPago,
  );
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading as="h3" variant="subsection">Movimiento bancario</SectionHeading>
        <EstadoPagoBancario movimiento={movimiento} cerrar={cerrar} />
      </div>
      <div className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <ConceptoCobro cobro={cobro} concepto={movimiento.concepto}>
              <p className="text-body font-medium [overflow-wrap:anywhere]">{movimiento.concepto ?? "Movimiento del banco"}</p>
            </ConceptoCobro>
            <p className="text-body-sm text-muted-foreground">
              {formatDate(movimiento.fecha)} · {movimiento.cuenta_alias ?? "Cuenta"} ·{" "}
              {esCargo ? "Cargo" : "Abono"}
            </p>
            {movimiento.referencia ? (
              <p className="break-words text-body-sm text-muted-foreground">Ref. <span className="font-mono">{movimiento.referencia}</span></p>
            ) : null}
          </div>
          <span className={`whitespace-nowrap tabular-nums text-body font-semibold ${esCargo ? "text-destructive" : "text-success"}`}>
            {esCargo ? "−" : "+"} {formatCurrency(monto, monedaMovimiento)}
          </span>
        </div>
        {movimiento.conciliado_at ? (
          <p className="text-label text-muted-foreground">
            Registro en el auxiliar el {formatDate(movimiento.conciliado_at)}
          </p>
        ) : null}
        {volverAlAuxiliar ? (
          <Button variant="outline" size="sm" className="min-h-11" onClick={volverAlAuxiliar}>Volver al auxiliar</Button>
        ) : cuentaId ? (
          <Link
            to={`/tesoreria/estado-cuenta?cuenta=${cuentaId}&mes=${movimiento.fecha.slice(0, 7)}`}
            className="inline-flex min-h-11 items-center gap-1 text-body-sm font-medium text-primary hover:underline"
          >
            <Landmark className="h-3.5 w-3.5" />
            Ver en el auxiliar
          </Link>
        ) : null}
      </div>
    </section>
  );
}
