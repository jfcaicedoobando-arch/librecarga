/**
 * Definición de columnas + filtro de la bandeja de pagos programados.
 * Extraído de `TesoreriaPagosProgramados` para bajar su tamaño/complejidad.
 */
import { CalendarClock, ShieldCheck, Wallet } from "lucide-react";
import { defineColumns } from "@/components/shared/DataTable";
import { moneyColumn } from "@/components/shared/dataTable/columnBuilders";
import { formatDate } from "@/lib/formatters";
import { hoyMx, isoUtcDay, parseLocalMx } from "@/lib/date/mx";
import { ToneBadge } from "@/components/shared/ToneBadge";
import { Button } from "@/components/ui/button";
import type { FacturaProgramableRow } from "@/features/tesoreria/services/pagosProgramados";
import { puedeEjecutarPago, type FacturaProgramable } from "@/features/tesoreria/domain/pagosProgramados";
import { COL_W } from "@/components/shared/dataTable/columnWidths";


export const FILTROS_BANDEJA = ["todas", "programadas", "treinta_dias"] as const;
export type FiltroBandeja = (typeof FILTROS_BANDEJA)[number];

/** Filtra la lista completa de facturas programables según el filtro explícito del usuario. */
export function filtrarProgramables(data: FacturaProgramableRow[], filtro: FiltroBandeja): FacturaProgramable[] {
  let rows = data;
  if (filtro === "programadas") rows = rows.filter((r) => r.fecha_programada_pago);
  if (filtro === "treinta_dias") {
    // P2-6.8: se normaliza a medianoche para que la bandeja y el KPI de
    // Tesorería usen exactamente la misma ventana (día 30 incluido).
    // MNY-09: la ventana es "hoy y los próximos 30 días"; sin límite inferior
    // también entraban facturas ya vencidas, que no son "vencen en 30 días".
    const hoyIso = hoyMx();
    const limiteDate = parseLocalMx(hoyIso);
    limiteDate.setUTCDate(limiteDate.getUTCDate() + 30);
    const limiteIso = isoUtcDay(limiteDate);
    rows = rows.filter((r) => {
      const f = (r.fecha_programada_pago ?? r.fecha_vencimiento)?.slice(0, 10);
      if (!f) return false;
      return f >= hoyIso && f <= limiteIso;
    });
  }
  return rows;
}

export function buildPagosProgramadosColumns(
  abrirDialogoPago: (f: FacturaProgramable) => void,
  // CI-02: la navegación a la factura de Compras llega como callback (sin
  // <Link> inline en la celda, patrón de tablas del proyecto). Sirve para
  // programar la fecha y para revisar la aprobación.
  onAbrirFactura: (f: FacturaProgramable) => void,
  canPagarProveedor = true,
) {
  return defineColumns<FacturaProgramable>([
    {
      id: "proveedor",
      header: "Proveedor",
      accessorFn: (r) => r.proveedor_nombre ?? "",
      meta: { width: COL_W.ruta, className: "font-medium truncate" },
    },
    {
      id: "folio",
      header: "Folio",
      accessorFn: (r) => r.folio_proveedor ?? "",
      // VT-30: nowrap — el folio "AAV-2026-1188" se rompía en dos líneas.
      meta: { width: COL_W.folio, className: "font-mono text-body-sm whitespace-nowrap" },
    },
    {
      id: "fecha",
      header: "Fecha (Venc/Prog)",
      meta: { width: COL_W.monto, className: "text-body-sm" },
      cell: ({ row }) => {
        const r = row.original;
        const fecha = r.fecha_programada_pago ?? r.fecha_vencimiento;
        return (
          <div className="flex items-center gap-1.5">
            <span>{fecha ? formatDate(fecha) : "—"}</span>
            {r.fecha_programada_pago && (
              <ToneBadge tone="info" size="sm">Prog.</ToneBadge>
            )}
          </div>
        );
      },
    },
    {
      ...moneyColumn<FacturaProgramable>({
        id: "monto",
        header: "Monto",
        accessor: (r) => r.total,
        currencyAccessor: (r) => r.moneda,
      }),
      meta: { width: COL_W.folio, align: "right" },
    },
    {
      ...moneyColumn<FacturaProgramable>({
        id: "saldo",
        header: "Saldo",
        accessor: (r) => r.saldo,
        currencyAccessor: (r) => r.moneda,
      }),
      meta: { width: COL_W.folio, align: "right", className: "font-semibold" },
    },
    {
      id: "acciones",
      header: "",
      meta: { width: COL_W.monto, align: "right" },
      // MNY-04: `ejecutar_pago_programado` exige fecha programada
      // (LC_PAGO_SIN_PROGRAMACION). Sin ella el botón fallaba siempre; ahora la
      // acción es programar la fecha en la factura de Compras.
      // MNY-P2.5: además, el trigger `pagos_proveedor_requiere_aprobacion`
      // rechaza pagar una factura sin aprobar. La factura sigue visible en la
      // bandeja, pero la acción es ir a aprobarla.
      cell: ({ row }) => {
        const f = row.original;
        if (!puedeEjecutarPago(f)) {
          const rechazada = (f.estado_aprobacion ?? "").trim().toLowerCase() === "rechazada";
          return (
            <div className="flex items-center justify-end gap-2">
              <ToneBadge tone={rechazada ? "destructive" : "warning"} size="sm">
                {rechazada ? "Rechazada" : "Por aprobar"}
              </ToneBadge>
              <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); onAbrirFactura(f); }}>
                <ShieldCheck className="size-3.5 mr-1.5" /> Revisar aprobación
              </Button>
            </div>
          );
        }
        return f.fecha_programada_pago ? (
          canPagarProveedor ? (
            <Button size="sm" variant="outline" onClick={() => abrirDialogoPago(f)}>
              <Wallet className="size-3.5 mr-1.5" /> Registrar pago
            </Button>
          ) : (
            <ToneBadge tone="neutral" size="sm">Sólo Tesorería / Admin (SoD)</ToneBadge>
          )
        ) : (
          <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); onAbrirFactura(f); }}>
            <CalendarClock className="size-3.5 mr-1.5" /> Programar pago
          </Button>
        );
      },
    },
  ]);
}
