/**
 * R6-N2 — Bitácora de tesorería de una factura de proveedor.
 *
 * Muestra, en lenguaje de negocio, cada movimiento de tesorería generado al
 * registrar o eliminar un pago: quién lo hizo, cuándo, monto, cuenta bancaria
 * y si el movimiento bancario quedó creado o dado de baja.
 * Incluye filtros por fecha, tipo de movimiento y usuario/operador, además de
 * ordenamiento por fecha.
 */
import { resumenCorreccionPago } from "../services/bitacoraTesoreriaCorreccion";
import { esRegistro } from "@/lib/domain/registros";
import { useMemo, useState } from "react";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useBitacora } from "@/features/auditoria";
import { useCuentasBancarias } from "@/features/tesoreria";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { BitacoraTesoreriaFila } from "./BitacoraTesoreriaSection.fila";
import { BitacoraTesoreriaToolbar } from "./BitacoraTesoreriaToolbar";
import { BitacoraTesoreriaExportButtons } from "./BitacoraTesoreriaExportButtons";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { Landmark, FilterX } from "lucide-react";
import { filasBitacoraExport } from "@/features/cxp/services/bitacoraTesoreriaExport";
import {
  FILTROS_BITACORA_TESORERIA_INICIALES,
  descripcionFiltrosBitacora,
  filtrarOrdenarBitacoraTesoreria,
  hayFiltrosBitacoraActivos,
  usuariosBitacora,
  type FiltrosBitacoraTesoreria,
} from "@/features/cxp/services/bitacoraTesoreriaFiltros";

interface Props {
  facturaId: string;
  monedaFactura: string;
  /** Folio mostrado en el archivo exportado. */
  folio?: string;
  proveedor?: string;
  compacta?: boolean;
}

export function BitacoraTesoreriaSection({
  facturaId, monedaFactura, folio, proveedor, compacta,
}: Props) {
  const { organizationId } = useOrgActiva();
  const { data, isLoading, isPlaceholderData, isError, isFetching, refetch } = useBitacora({
    entidadId: facturaId,
    organizationId,
    historialPagoProveedor: true,
  });
  const { data: cuentas = [] } = useCuentasBancarias(false);
  const [filtros, setFiltros] = useState<FiltrosBitacoraTesoreria>(
    FILTROS_BITACORA_TESORERIA_INICIALES,
  );

  const nombreCuenta = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const c of cuentas) mapa.set(c.id, etiquetaCuenta(c));
    return mapa;
  }, [cuentas]);

  const entradas = useMemo(() => data?.datos ?? [], [data]);
  const usuarios = useMemo(() => usuariosBitacora(entradas), [entradas]);
  const visibles = useMemo(
    () => filtrarOrdenarBitacoraTesoreria(entradas, filtros),
    [entradas, filtros],
  );
  const filasExport = useMemo(
    () =>
      filasBitacoraExport(
        visibles.map((e) => ({
          accion: e.accion,
          created_at: e.created_at,
          usuario_email: e.usuario_email,
          usuario_id: e.usuario_id,
          // SAFE-CAST: `detalles` es jsonb; las lecturas son defensivas por clave.
          detalles: (e.detalles ?? {}) as Record<string, unknown>,
        })),
        { monedaFactura, nombreCuenta },
      ),
    [visibles, monedaFactura, nombreCuenta],
  );

  // useBitacora conserva temporalmente las filas de la entidad anterior.
  // Nunca se exportan con el ID y la identidad de la factura recién elegida.
  if (!organizationId || isLoading || isPlaceholderData) return <ListSkeleton rows={3} />;
  if (isError) return <ErrorStateInline
    title="No se pudo consultar la bitácora de tesorería"
    message="Reintenta para cargar el historial completo de la factura."
    onRetry={() => void refetch()}
    retrying={isFetching}
  />;

  const vacioPorFiltros = entradas.length > 0 && visibles.length === 0;

  const contenido = (
    <section className="space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <SectionHeading
          as="h2"
          description="Historial de registro, correcciones y bajas. Cada evento conserva la cuenta que tenía en ese momento."
        >
          Bitácora de tesorería
        </SectionHeading>
        <BitacoraTesoreriaExportButtons
          facturaId={facturaId}
          filas={filasExport}
          folio={folio ?? facturaId}
          proveedor={proveedor}
          filtrosAplicados={descripcionFiltrosBitacora(filtros)}
        />
      </header>

      {entradas.length > 0 && (
        <BitacoraTesoreriaToolbar filtros={filtros} onChange={setFiltros} usuarios={usuarios} />
      )}

      {entradas.length > 0 && (
        <p className="text-body-sm text-muted-foreground tabular-nums">
          {visibles.length} de {entradas.length} movimiento{entradas.length === 1 ? "" : "s"}
          {hayFiltrosBitacoraActivos(filtros) ? " (con filtros aplicados)" : ""}
        </p>
      )}

      {entradas.length === 0 ? (
        <div className="rounded-md border border-dashed">
          <EmptyStateInline
            icon={Landmark}
            message="Aún no hay movimientos de tesorería para esta factura."
            className="py-4"
          />
        </div>
      ) : vacioPorFiltros ? (
        <div className="rounded-md border border-dashed">
          <EmptyStateInline
            icon={FilterX}
            message="Ningún movimiento coincide con los filtros seleccionados."
            className="py-4"
          />
        </div>
      ) : (
        <ul className="divide-y rounded-md border">
          {visibles.map((e) => (
            <BitacoraTesoreriaFila
              key={e.id}
              accion={e.accion}
              createdAt={e.created_at}
              usuarioEmail={e.usuario_email}
            usuarioId={e.usuario_id}
              detalles={(e.detalles ?? {}) as Record<string, unknown>}
              monedaFactura={monedaFactura}
              nombreCuenta={nombreCuenta}
            />
          ))}
        </ul>
      )}
    </section>
  );
  if (!compacta) return contenido;
  return <details className="rounded-md border px-3 text-body-sm open:pb-3">
    <ResumenBitacora entradas={entradas} nombreCuenta={nombreCuenta} />
    {contenido}
  </details>;
}

function ResumenBitacora({ entradas, nombreCuenta }: {
  entradas: readonly { accion: string; detalles?: unknown }[];
  nombreCuenta: ReadonlyMap<string, string>;
}) {
  const correcciones = entradas.filter(e => e.accion === "corregir_pago_proveedor");
  const detalles = correcciones[0]?.detalles;
  const cambio = correcciones.length === 1 && esRegistro(detalles) ? resumenCorreccionPago(detalles, nombreCuenta) : null;
  return <summary className="cursor-pointer py-3 min-h-11 md:min-h-0 rounded-sm font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      Ver bitácora de tesorería ({entradas.length})
      {cambio && <span className="mt-1 block font-normal [overflow-wrap:anywhere]">
        Pago corregido · {[cambio.cuenta, cambio.fecha].filter(Boolean).join(" · ") || "Ver motivo"}
      </span>}
      {correcciones.length > 1 && <span className="block font-normal">{correcciones.length} correcciones registradas</span>}
    </summary>;
}
