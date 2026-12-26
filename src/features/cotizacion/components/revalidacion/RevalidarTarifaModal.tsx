/**
 * Modal de revalidación de tarifa.
 * 3 modos según severidad:
 *   - sin_cambios → no debe mostrarse (caller decide).
 *   - informativa → tabla de deltas + botones Mantener / Refrescar.
 *   - bloqueante  → mensaje + botón "Solicitar re-aprobación a ventas".
 */
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import type { ResultadoRevalidacion } from "@/features/cotizacion/domain/revalidacionTarifa";
import { formatCurrency } from "@/lib/formatters";

import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead } from "@/components/shared/DetailTable";
interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  resultado: ResultadoRevalidacion | null;
  onMantener: () => void;
  onRefrescar: () => void;
  onSustituir?: () => void;
  onSolicitarReaprobacion: () => void;
  /** R201-COT-02: sólo se usa cuando ventas ya re-aprobó este mismo delta. */
  onCrearConReaprobacion?: () => void;
  loading?: boolean;
}

const fmtMoney = (n: number | null, moneda: "USD" | "MXN"): string =>
  n == null ? "—" : formatCurrency(n, moneda);

function descripcionAcciones(description: string, esBloqueante: boolean, puedeRefrescar: boolean) {
  if (esBloqueante) return description;
  const aviso = puedeRefrescar
    ? "Las opciones Crear embarque confirman la creación con esos costos."
    : "No hay una tarifa vigente para actualizar los costos.";
  return `${description} ${aviso}`;
}

export function RevalidarTarifaModal({
  open, onOpenChange, resultado,
  onMantener, onRefrescar, onSustituir, onSolicitarReaprobacion,
  onCrearConReaprobacion, loading,
}: Props) {
  if (!resultado) return null;
  const { severidad, cambios, tarifa_vigente, umbral_pct, max_delta_pct } = resultado;
  const esBloqueante = severidad === "bloqueante";
  const reaprobada = resultado.reaprobacion_vigente === true;
  const puedeRefrescar = tarifa_vigente && Boolean(resultado.tarifa_id_vigente);

  const title = (
    <span className="flex items-center gap-2">
      {esBloqueante ? (
        <AlertCircle className="h-4 w-4 text-destructive" aria-hidden />
      ) : (
        <AlertTriangle className="h-4 w-4 text-warning" aria-hidden />
      )}
      {esBloqueante
        ? "Tarifa requiere re-aprobación de ventas"
        : reaprobada
          ? "Ventas ya re-aprobó esta tarifa"
          : puedeRefrescar ? "Cambios menores en la tarifa vigente" : "Tarifa vigente no disponible"}
    </span>
  );

  const description = reaprobada
    ? `Ventas autorizó estos cambios (máximo observado: ${max_delta_pct}%). Elige cómo quedan los costos del embarque.`
    : !tarifa_vigente
      ? "La tarifa asociada a esta cotización ya no está vigente."
      : `Se detectaron cambios respecto a la tarifa cotizada (umbral configurado: ${umbral_pct}%, máximo observado: ${max_delta_pct}%).`;

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={ShieldCheck}
      title={title}
      description={descripcionAcciones(description, esBloqueante, puedeRefrescar)}
      size="2xl"
      // Mientras se crea el embarque o se solicita la re-aprobación no se
      // permite cerrar con ESC / clic fuera / botón X (el shell marca aria-busy).
      busy={loading}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancelar
          </Button>
          {esBloqueante ? (
            <Button
              variant="default"
              onClick={onSolicitarReaprobacion}
              disabled={loading}
              loading={loading}
              aria-label="Solicitar re-aprobación a ventas"
            >
              Solicitar re-aprobación a ventas
            </Button>
          ) : (
            <>
              {reaprobada && onCrearConReaprobacion && (
                <Button variant="outline" onClick={onCrearConReaprobacion} disabled={loading}>
                  Crear embarque con re-aprobación de ventas
                </Button>
              )}
              <Button variant="outline" onClick={onMantener} disabled={loading}>
                Crear embarque con costos cotizados
              </Button>
              {onSustituir && (
                <Button variant="outline" onClick={onSustituir} disabled={loading}>
                  Elegir otra tarifa…
                </Button>
              )}
              <Button onClick={onRefrescar} disabled={loading || !puedeRefrescar} loading={loading}>
                {!loading && <RefreshCw className="h-4 w-4 mr-2" aria-hidden />}
                Crear embarque con tarifa vigente
              </Button>
            </>
          )}
        </>
      }
    >
      {cambios.length > 0 && (
        <div className="border rounded-md overflow-x-auto">
          <Table className="w-full min-w-[540px] text-body">
            <TableHeader className="bg-muted/50">
              <TableRow className="text-left">
                <DetailTableHead>Concepto</DetailTableHead>
                <DetailTableHead className="text-right">Cotizado</DetailTableHead>
                <DetailTableHead className="text-right">Vigente</DetailTableHead>
                <DetailTableHead className="text-right">Delta</DetailTableHead>
                <DetailTableHead className="text-right">%</DetailTableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cambios.map((c, i) => (
                <TableRow key={`${c.concepto}-${i}`} className="border-t">
                  <TableCell>
                    {c.concepto}
                    {c.motivo === "eliminado" && (
                      <Badge variant="destructive" className="ml-2">Eliminado</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMoney(c.monto_anterior, c.moneda)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMoney(c.monto_actual, c.moneda)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMoney(c.delta_abs, c.moneda)}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.delta_pct == null ? "—" : `${c.delta_pct}%`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </FormDialogShell>
  );
}
