/**
 * Fila individual de la tabla de pagos en DialogDetallePagosProveedor.
 * Extraída para mantener el archivo de sections ≤ 200 líneas.
 * v13.190.0 · Ola 2 · Item 3 — muestra el estado de conciliación bancaria.
 */
import { Pencil, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatFechaDia, formatTipoCambio } from "@/lib/formatters";
import { ConciliacionPagoCell } from "./ConciliacionPagoCell";
import { Hint } from "@/components/shared/Hint";
import { esPagoAnticipo, origenPagoAnticipo, type PagoConOrigenAnticipo } from "../domain/pagoAnticipoOrigen";
import type { PagoProveedorConMov } from "../services/pagosProveedorTypes";
import type { VinculoPdfMovimiento } from "@/features/tesoreria";

import { TableCell, TableRow } from "@/components/ui/table";
export interface PagoRow extends PagoConOrigenAnticipo {
  es_ajuste?: boolean;
  id: string;
  /** Sello de versión para el bloqueo optimista al editar (H5). */
  updated_at?: string | null;
  fecha_pago: string;
  metodo_pago: string;
  notas?: string | null;
  referencia?: string | null;
  monto: number | string;
  moneda: string;
  tipo_cambio_usd?: number | string | null;
  diferencia_cambiaria_mxn?: number | string | null;
  cuenta_bancaria_id?: string | null;
  lote_id?: string | null;
  bbva_movimientos?: PagoProveedorConMov["bbva_movimientos"];
  pagos_proveedor_lote?: PagoProveedorConMov["pagos_proveedor_lote"];
}

interface Props {
  pago: PagoRow;
  canEdit: boolean;
  pilotoBancario?: boolean;
  cuentaActual?: string;
  conCambio?: boolean;
  verificando?: boolean;
  falloPdf?: boolean;
  vinculosPdf?: ReadonlyMap<string, VinculoPdfMovimiento>;
  onEliminar: (id: string) => void;
  onEditar?: (pago: PagoRow) => void;
}

function apuntePorPago(p: PagoRow) {
  const movimientos = p.lote_id ? p.pagos_proveedor_lote?.bbva_movimientos : p.bbva_movimientos;
  return movimientos?.find(m => !m.deleted_at && (p.es_ajuste || m.estado_conciliacion === "Conciliado")) ?? null;
}

function BancoPago({ pago: p, canEdit, pilotoBancario, cuentaActual, vinculosPdf, verificando, falloPdf }: Props) {
  const mov = apuntePorPago(p);
  const esEfectivo = ["efectivo", "01"].includes(p.metodo_pago.trim().toLowerCase());
  return (
    <div className="space-y-1">
        {cuentaActual && <p className="text-label text-muted-foreground">Cuenta actual · {cuentaActual}</p>}
        {esEfectivo && !esPagoAnticipo(p) && !p.es_ajuste && !mov ? (
          <span className="text-label text-muted-foreground">Efectivo · sin cargo bancario</span>
        ) : <ConciliacionPagoCell
          esAjuste={p.es_ajuste === true}
          pagoId={p.id}
          fechaPago={p.fecha_pago}
          monto={Number(p.monto)}
          moneda={p.moneda}
          tipoCambio={Number(p.tipo_cambio_usd) || null}
          cuentaBancariaId={p.cuenta_bancaria_id ?? null}
          movimiento={mov}
          pilotoBancario={pilotoBancario}
          vinculoPdf={mov ? vinculosPdf?.get(mov.id) : undefined}
          consultaPdfDisponible={vinculosPdf !== undefined}
          origenAnticipo={origenPagoAnticipo(p)}
          disabled={!canEdit || !!p.lote_id || esEfectivo || !!verificando || !!falloPdf}
        />}
        {p.lote_id && <p className="text-label text-muted-foreground">Cargo compartido del lote</p>}
    </div>
  );
}

function proteccionBancaria({ pago: p, vinculosPdf, verificando, falloPdf }: Props) {
  const apunte = apuntePorPago(p);
  if (apunte && !esPagoAnticipo(p) && !p.es_ajuste) {
    if (verificando) return <span role="status" className="text-body-sm text-muted-foreground">Consultando evidencia…</span>;
    if (falloPdf) return <p className="text-body-sm text-muted-foreground">Actualiza el pago para verificar el vínculo antes de modificarlo.</p>;
    if (vinculosPdf?.has(apunte.id)) {
      return <p className="max-w-xs text-left text-body-sm text-muted-foreground">
        Para corregir o eliminar el pago, primero revisa el vínculo en Conciliación.
      </p>;
    }
  }
  return null;
}

function AccionesPago(props: Props) {
  const { pago: p, canEdit, onEliminar, onEditar, pilotoBancario } = props;
  if (!canEdit || p.lote_id) return null;
  const esAnticipo = esPagoAnticipo(p);
  const esEfectivo = ["efectivo", "01"].includes(p.metodo_pago.trim().toLowerCase());
  const correccionBancaria = pilotoBancario && !!p.cuenta_bancaria_id;
  const aviso = correccionBancaria && proteccionBancaria(props);
  if (aviso) return aviso;
  const etiquetaEditar = correccionBancaria ? "Corregir cuenta o fecha" : "Editar pago";
  const quitar = p.es_ajuste ? "Eliminar ajuste histórico" : "Eliminar pago";
  return (
      <div className="flex flex-wrap items-center gap-1 md:justify-end">
        {onEditar && !esAnticipo && !p.es_ajuste && !(correccionBancaria && esEfectivo) && (
          <Button variant="outline" size="sm" className="min-h-11 md:min-h-0"
            onClick={() => onEditar(p)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden />
            {etiquetaEditar}
          </Button>
        )}
          <Hint label={esAnticipo ? "Revertir aplicación de anticipo: conserva el cargo original" : quitar}>
            <Button
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11 md:h-7 md:w-7 md:min-h-0 md:min-w-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              onClick={() => onEliminar(p.id)}
              aria-label={esAnticipo ? "Revertir aplicación de anticipo" : quitar}
            >
              {esAnticipo ? <Undo2 className="h-3.5 w-3.5" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
            </Button>
          </Hint>
      </div>
  );
}

export function PagoFila(props: Props) {
  const { pago: p } = props;
  const tc = formatTipoCambio(p.tipo_cambio_usd ? Number(p.tipo_cambio_usd) : null);
  const dif = p.diferencia_cambiaria_mxn != null
    ? formatCurrency(Number(p.diferencia_cambiaria_mxn), "MXN") : "—";
  return (
    <TableRow className="hover:bg-muted/30 transition-colors">
      <TableCell className="whitespace-nowrap text-foreground">{formatFechaDia(p.fecha_pago)}</TableCell>
      <TableCell>
        <div className="flex flex-col">
          <span className="font-medium text-foreground">{p.metodo_pago}</span>
          {p.referencia && <span className="text-label text-muted-foreground">Ref: <span className="font-mono">{p.referencia}</span></span>}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap text-right tabular-nums font-medium text-foreground">
        {formatCurrency(Number(p.monto), p.moneda)}
      </TableCell>
      {props.conCambio !== false && <>
        <TableCell className="text-right tabular-nums text-body-sm text-muted-foreground">{tc}</TableCell>
        <TableCell className="text-right tabular-nums text-body-sm text-muted-foreground">{dif}</TableCell>
      </>}
      <TableCell><BancoPago {...props} /></TableCell>
      <TableCell className="text-right"><AccionesPago {...props} /></TableCell>
    </TableRow>
  );
}


export function PagoTarjeta(props: Props) {
  const { pago: p } = props;
  return (
    <li className="min-w-0 space-y-3 rounded-lg border bg-card p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-medium">{formatFechaDia(p.fecha_pago)} · {p.metodo_pago}</p>
        <p className="whitespace-nowrap font-semibold tabular-nums">{formatCurrency(Number(p.monto), p.moneda)}</p>
      </div>
      {p.referencia && <p className="break-words text-body-sm text-muted-foreground">Referencia · <span className="font-mono">{p.referencia}</span></p>}
      {p.tipo_cambio_usd != null && (p.moneda !== "MXN" || Number(p.tipo_cambio_usd) !== 1) && <p className="text-body-sm tabular-nums">
        Tipo de cambio · {formatTipoCambio(Number(p.tipo_cambio_usd))}
      </p>}
      {Number(p.diferencia_cambiaria_mxn ?? 0) !== 0 && <p className="text-body-sm tabular-nums">
        Diferencia cambiaria · {formatCurrency(Number(p.diferencia_cambiaria_mxn), "MXN")}
      </p>}
      <BancoPago {...props} />
      <AccionesPago {...props} />
    </li>
  );
}
