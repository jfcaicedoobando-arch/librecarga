import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
/**
 * Tesorería › Estado de cuenta bancario (v13.450.0).
 *
 * Extracto tipo banco: saldo inicial del periodo, movimientos cronológicos con
 * saldo corrido, filtros por fecha/concepto/tipo y exportación a CSV/PDF.
 */
import { useMemo, useState } from "react";
import { Link, useSearchParams, useNavigate } from "react-router";
import { ROUTES } from "@/constants/routes";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { AsyncBoundary } from "@/components/shared/states/AsyncBoundary";
import { KpiGridSkeleton } from "@/components/shared/skeletons";
import { CuentasBancariasEmptyState } from "@/features/tesoreria/components/CuentasBancariasEmptyState";
import { Landmark } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { useCuentasBancarias } from "@/features/tesoreria/hooks";
import { useEstadoCuenta } from "@/features/tesoreria/hooks/useEstadoCuenta";
import {
  filtrarMovimientos,
  type RangoFechas, type TipoMovimientoEstadoCuenta,
} from "@/features/tesoreria/domain/estadoCuenta";
import { mesBancarioValido, nombreMesBancario, rangoAuxiliarUrl } from "../domain/periodoBancarioUrl";
import { DetallePagoSheet } from "@/features/tesoreria/components/DetallePagoSheet";
import { destinoLote, sinLote } from "../domain/enlaceLote";
import type { RefPago } from "@/features/tesoreria/domain/pagoDetalle";
import { EstadoCuentaToolbar } from "./_sections/EstadoCuentaToolbar";
import { EstadoCuentaExportButtons } from "./_sections/EstadoCuentaExportButtons";
import { EstadoCuentaExtracto } from "./_sections/EstadoCuentaExtracto";

function cuentasListas(cargando: boolean, error: boolean, cantidad: number) {
  return !cargando && !error && cantidad > 0;
}

function enlaceConciliacion(cuentaId: string, desde: string) {
  const mesConciliacion = mesBancarioValido(desde.slice(0, 7));
  const nombreMes = nombreMesBancario(mesConciliacion);
  const queryConciliacion = new URLSearchParams({ cuenta: cuentaId });
  if (mesConciliacion) queryConciliacion.set("mes", mesConciliacion);
  return { nombreMes, queryConciliacion };
}

function filtrosEstadoCuenta([searchParams, setSearchParams]: ReturnType<typeof useSearchParams>) {
  const texto = searchParams.get("q") ?? "";
  const tipoParam = searchParams.get("tipo");
  const tipo: TipoMovimientoEstadoCuenta = tipoParam === "entradas" || tipoParam === "salidas" ? tipoParam : "todos";
  const filtrar = (q: string, filtro: TipoMovimientoEstadoCuenta) => {
    const next = sinLote(searchParams);
    if (q) next.set("q", q); else next.delete("q");
    if (filtro !== "todos") next.set("tipo", filtro); else next.delete("tipo");
    setSearchParams(next, { replace: true });
  };

  const setCuentaId = (id: string) => {
    setSearchParams((prev) => {
      const next = sinLote(prev);
      if (id) next.set("cuenta", id); else next.delete("cuenta");
      return next;
    }, { replace: true });
  };
  const setRango = ({ desde, hasta }: RangoFechas) => {
    setSearchParams((prev) => {
      const next = sinLote(prev);
      next.delete("mes");
      next.set("desde", desde);
      next.set("hasta", hasta);
      return next;
    }, { replace: true });
  };

  return { texto, tipo, filtrar, setCuentaId, setRango };
}

function usePagoEnlace([searchParams, setSearchParams]: ReturnType<typeof useSearchParams>, cuentaId: string, consulta: ReturnType<typeof useEstadoCuenta>) {
  const [refPago, setRefPago] = useState<RefPago | null>(null);
  const enlace = !consulta.isError && !consulta.isFetching ? destinoLote(searchParams, cuentaId, consulta.data) : null;
  const pago: RefPago | null = enlace ? { tipo: "lote_cobro", id: enlace.lote } : refPago;
  const cerrarPago = (open: boolean) => {
    if (open) return;
    setRefPago(null);
    if (enlace) setSearchParams(sinLote, { replace: true });
  };

  const aviso = searchParams.has("lote") && !enlace && !consulta.isFetching && !consulta.isLoading;
  return { enlace, pago, cerrarPago, aviso, setRefPago };
}

export default function TesoreriaEstadoCuenta() {
  useDocumentTitle("Estado de cuenta");
  const { data: cuentas = [], isLoading: cargandoCuentas, isError: errorCuentas, refetch: recargarCuentas } = useCuentasBancarias();
  const { canAdminCuentasBancarias } = usePermissions();
  const navigate = useNavigate();
  const busqueda = useSearchParams();
  const [searchParams] = busqueda;
  const cuentaSolicitada = searchParams.get("cuenta") ?? "";
  const cuentaActual = errorCuentas ? undefined : cuentas.find((c) => c.id === cuentaSolicitada);
  const cuentaId = cuentaActual?.id ?? "";
  const rango = rangoAuxiliarUrl(searchParams);
  const { nombreMes, queryConciliacion } = enlaceConciliacion(cuentaId, rango.desde);
  const { texto, tipo, filtrar, setCuentaId, setRango } = filtrosEstadoCuenta(busqueda);
  const consulta = useEstadoCuenta(cuentaId || null, rango.desde, rango.hasta);
  const estado = consulta.data;
  const visibles = useMemo(
    () => filtrarMovimientos(estado?.movimientos ?? [], { texto, tipo }),
    [estado, texto, tipo],
  );
  const limpiarMovimientos = () => filtrar("", "todos");
  const { enlace, pago, cerrarPago, aviso, setRefPago } = usePagoEnlace(busqueda, cuentaId, consulta);

  return (
    <PageContainer>
      <PageHeader
        title="Estado de cuenta"
        description="Consulta los movimientos del auxiliar y el saldo del periodo seleccionado"
        actions={
          <>
            {cuentaId && (
              <Button asChild variant="outline" size="sm">
                <Link to={`${ROUTES.TESORERIA_CONCILIACION}?${queryConciliacion}`}>
                  {nombreMes ? `Ver conciliación de ${nombreMes}` : "Ver conciliación bancaria"}
                </Link>
              </Button>
            )}
            {estado && !consulta.isError && (
              <EstadoCuentaExportButtons estado={estado} movimientos={visibles} filtros={{ texto, tipo }} />
            )}
          </>
        }
      />

      {!cuentasListas(cargandoCuentas, errorCuentas, cuentas.length) ? (
        <AsyncBoundary isLoading={cargandoCuentas} isError={errorCuentas} onRetry={recargarCuentas}
          skeleton={<KpiGridSkeleton count={3} heightClass="h-32" desktopCols={3} />}
          errorTitle="No se pudieron cargar las cuentas bancarias">
          <Card><CardContent density="compact">
            <CuentasBancariasEmptyState puedeAdministrar={canAdminCuentasBancarias}
              onAdministrar={() => navigate("/tesoreria/cuentas")} />
          </CardContent></Card>
        </AsyncBoundary>
      ) : (
        <>
      <EstadoCuentaToolbar
        cuentas={cuentas}
        cuentaId={cuentaId}
        onCuentaChange={setCuentaId}
        rango={rango}
        onRangoChange={setRango}
        texto={texto}
        onTextoChange={q => filtrar(q, tipo)}
        tipo={tipo}
        onTipoChange={filtro => filtrar(texto, filtro)}
      />

      {aviso && (
        <p role="status" className="text-body-sm">No se pudo verificar el lote para esta cuenta y fecha.</p>
      )}
      {!cuentaId ? (
        <Card>
          <CardContent density="compact">
            <EmptyStateInline icon={Landmark} message={cuentaSolicitada
              ? "Esta cuenta ya no está disponible. Selecciona otra."
              : "Selecciona una cuenta para ver su estado de cuenta."} />
          </CardContent>
        </Card>
      ) : (
        <EstadoCuentaExtracto consulta={consulta} visibles={visibles}
          resetKey={`${cuentaId}:${rango.desde}:${rango.hasta}:${texto}:${tipo}`}
          onAbrirPago={setRefPago} onLimpiarFiltros={limpiarMovimientos} />
      )}

        </>
      )}

      {pago ? (
        <DetallePagoSheet
          ref_pago={pago} desdeAuxiliar enlace={enlace}
          onOpenChange={cerrarPago}
        />
      ) : null}
    </PageContainer>
  );
}
