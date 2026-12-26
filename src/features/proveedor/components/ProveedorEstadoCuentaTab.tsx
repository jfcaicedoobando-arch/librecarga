/**
 * Ola 2 — Pestaña "Estado de cuenta" del proveedor: antigüedad de saldos,
 * movimientos cronológicos con saldo corrido y exportación CSV/PDF.
 */
import { useMemo, useState } from "react";
import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { CardSkeleton } from "@/components/shared/skeletons";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { getErrorMessage } from "@/lib/errors";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { roundMoney } from "@/lib/financial/financialUtils";
import { todayLocalISO } from "@/lib/date/today";
import { useProveedorMovimientos } from "@/features/proveedor/hooks/useProveedorMovimientos";
import {
  agingPorMoneda, conSaldoCorrido, filtrarPorRango,
  type EstadoCuentaMovimientos,
} from "@/features/proveedor/domain/movimientosProveedor";
import {
  descargarEstadoCuentaCsv, descargarEstadoCuentaPdf,
} from "@/features/proveedor/hooks/estadoCuentaDescargas";
import { ProveedorAgingCard } from "./ProveedorAgingCard";
import { ProveedorMovimientosTable } from "./ProveedorMovimientosTable";

interface Props {
  proveedorId: string;
  proveedorNombre: string;
  rfc?: string | null;
}

// Ola 12 · R3FE-02: defaults en fecha LOCAL (America/Mexico_City), no UTC.
function isoHoy(): string { return todayLocalISO(); }
function isoHaceUnAnio(): string { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return todayLocalISO(d); }
function alcanceExport(data: EstadoCuentaMovimientos | undefined) { return { hayMas: data?.hay_mas, totalMovimientos: data?.total_movimientos }; }

function puedeExportarEstadoCuenta(consulta: ReturnType<typeof useProveedorMovimientos>, invalidas: boolean) {
  return !invalidas && Boolean(consulta.data) && !consulta.isLoading && !consulta.isFetching && !consulta.isError;
}

function renderEstadoConsulta(consulta: ReturnType<typeof useProveedorMovimientos>) {
  if (consulta.isLoading) return <div role="status" aria-label="Cargando movimientos del periodo"><CardSkeleton /></div>;
  if (!consulta.isError) return null;
  return <ErrorStateInline title="No pudimos cargar el estado de cuenta" message={getErrorMessage(consulta.error)} onRetry={() => void consulta.refetch()} retrying={consulta.isFetching} />;
}

export function ProveedorEstadoCuentaTab({ proveedorId, proveedorNombre, rfc }: Props) {
  const [desde, setDesde] = useState(isoHaceUnAnio);
  const [hasta, setHasta] = useState(isoHoy);
  const [desdeInvalida, setDesdeInvalida] = useState(false);
  const [hastaInvalida, setHastaInvalida] = useState(false);
  const [descargando, setDescargando] = useState(false);
  const consulta = useProveedorMovimientos(proveedorId, desde, hasta);
  const { data, isFetching } = consulta;

  const movimientos = useMemo(
    () => conSaldoCorrido(
      filtrarPorRango(data?.movimientos ?? [], desde, hasta),
      data?.saldo_apertura ?? [],
    ),
    [data?.movimientos, data?.saldo_apertura, desde, hasta],
  );
  const aging = useMemo(() => agingPorMoneda(data?.aging ?? []), [data?.aging]);
  const saldos = useMemo(() => (data?.saldos ?? []).map((s) => {
    const cargos = roundMoney(s.cargos);
    const abonos = roundMoney(s.abonos);
    return { moneda: s.moneda, cargos, abonos, saldo: roundMoney(cargos - abonos) };
  }), [data?.saldos]);
  const diferenciasAging = useMemo(() => saldos
    .map((s) => ({ moneda: s.moneda, diff: roundMoney(s.saldo - roundMoney(aging.find((a) => a.moneda === s.moneda)?.total ?? 0)) }))
    .filter((d) => Math.abs(d.diff) >= 0.01), [saldos, aging]);
  const apertura = data?.saldo_apertura ?? [];
  const puedeDescargar = puedeExportarEstadoCuenta(consulta, desdeInvalida || hastaInvalida);
  const datosExport = {
    proveedorId, proveedorNombre, rfc, desde, hasta, movimientos, aging, saldos,
    saldoApertura: apertura, ...alcanceExport(data),
  };

  const handlePdf = async () => {
    if (!puedeDescargar || descargando) return;
    setDescargando(true);
    try {
      await descargarEstadoCuentaPdf(datosExport);
    } finally {
      setDescargando(false);
    }
  };
  const estadoConsulta = renderEstadoConsulta(consulta);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent density="compact" className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="prov-ec-desde" size="sm" className="text-muted-foreground">Desde</Label>
            <DatePickerMx id="prov-ec-desde" value={desde} onChange={setDesde} max={hasta} allowClear={false} onInvalidChange={setDesdeInvalida} aria-label="Fecha inicial del estado de cuenta" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="prov-ec-hasta" size="sm" className="text-muted-foreground">Hasta</Label>
            <DatePickerMx id="prov-ec-hasta" value={hasta} onChange={setHasta} min={desde} allowClear={false} onInvalidChange={setHastaInvalida} aria-label="Fecha final del estado de cuenta" />
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={!puedeDescargar} onClick={() => descargarEstadoCuentaCsv(datosExport)}>
              <Download className="mr-2 size-4" /> CSV
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={!puedeDescargar} loading={descargando} onClick={handlePdf}>
              <FileText className="mr-2 size-4" /> PDF
            </Button>
          </div>
          <p hidden={!isFetching || !!estadoConsulta} role="status" className="basis-full text-body-sm text-muted-foreground">
            Actualizando movimientos del periodo…
          </p>
        </CardContent>
      </Card>

      {estadoConsulta ?? (
        <>
          <ProveedorAgingCard aging={aging} />

          {saldos.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Saldos por moneda</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-6">
                {saldos.map((s) => (
                  <div key={s.moneda}>
                    <p className="text-body-sm text-muted-foreground">
                      {s.moneda} · saldo global · cargos {formatCurrency(s.cargos, s.moneda)} ·{" "}
                      abonos{" "}
                      {formatCurrency(s.abonos, s.moneda)}
                    </p>
                    <p className="text-kpi font-semibold tabular-nums">
                      {formatCurrency(s.saldo, s.moneda)}
                    </p>
                  </div>
                ))}
                <p className="w-full text-body-sm text-muted-foreground">
                  {diferenciasAging.length > 0 ? (
                    <>
                      Saldo global al día de hoy (sin filtro de periodo). Diferencia vs. antigüedad (
                      {diferenciasAging.map((d) => `${d.moneda}: ${formatCurrency(d.diff, d.moneda)}`).join(" · ")}
                      ): puede explicarse por anticipos sin aplicar o tolerancias de facturas marcadas como Pagada.
                    </>
                  ) : (
                    "Saldo global al día de hoy (sin filtro de periodo); cuadra contra la antigüedad de saldos."
                  )}
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>
                Movimientos
                <span className="ml-2 font-normal text-muted-foreground tabular-nums">
                  {movimientos.length}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              {apertura.length > 0 && (
                <div className="flex flex-wrap gap-x-6 gap-y-1 border-b px-4 py-3">
                  {apertura.map((a) => (
                    <p key={a.moneda} className="text-body-sm text-muted-foreground">
                      Saldo inicial {a.moneda} (antes del {formatDate(desde)}):{" "}
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatCurrency(a.saldo, a.moneda)}
                      </span>
                    </p>
                  ))}
                </div>
              )}
              {data?.hay_mas && (
                <p className="px-4 pt-3 text-body-sm text-warning">
                  Mostrando los {movimientos.length} movimientos más recientes del periodo
                  (total: {data.total_movimientos}). Acota el rango de fechas para ver el resto.
                </p>
              )}
              <ProveedorMovimientosTable movimientos={movimientos} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
