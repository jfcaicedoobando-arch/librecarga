/**
 * Tabla migrada a `DataTable` (Ola F, punto 8).
 */
import { useState } from "react";
import { Plus, CheckCircle2, Receipt, Ban, ShieldCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Hint } from "@/components/shared/Hint";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { useAprobarLiquidacion, useLiquidaciones } from "@/features/comisiones/hooks";
import { accionesLiquidacion, ROLES_PAGAN_LIQUIDACION } from "@/features/comisiones/domain/aprobacionLiquidacion";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { useAuth } from "@/lib/contexts/AuthContext";
import { DialogCancelarLiquidacion } from "./DialogCancelarLiquidacion";
import { DialogGenerarLiquidacion } from "./DialogGenerarLiquidacion";
import { DialogRegistrarPagoLiquidacion } from "./DialogRegistrarPagoLiquidacion";
import { LiquidacionMobileCard } from "./LiquidacionMobileCard";
import type { LiquidacionRow } from "@/features/comisiones/services";
import type { UsuarioVendedor } from "../services/vendedoras";

type VendedoraOpt = UsuarioVendedor;

export function TabLiquidaciones({ vendedoras, origen }: { vendedoras: VendedoraOpt[]; origen?: string }) {
  const { data: liquidaciones = [], isLoading, isError, refetch, isFetching } = useLiquidaciones();
  const [genOpen, setGenOpen] = useState(false);
  const [pagoOpen, setPagoOpen] = useState<LiquidacionRow | null>(null);
  const [cancelOpen, setCancelOpen] = useState<LiquidacionRow | null>(null);
  const [aprobarOpen, setAprobarOpen] = useState<LiquidacionRow | null>(null);
  const aprobar = useAprobarLiquidacion();
  // Ola 4 · N28: mismos roles que la RPC/RLS. Gerencia no genera ni paga:
  // revisa y aprueba; sin esa aprobación no se ofrece registrar el pago.
  const { effectiveRole } = useAuth();
  const puedeGestionar = effectiveRole != null && ROLES_PAGAN_LIQUIDACION.includes(effectiveRole);

  const columns: ColumnDef<LiquidacionRow, unknown>[] = defineColumns<LiquidacionRow>([
    { id: "periodo", header: "Periodo", meta: { width: COL_W.folio, className: "font-mono text-body-sm" }, cell: ({ row }) => row.original.periodo },
    {
      id: "vendedora", header: "Vendedora", meta: { width: COL_W.nombre },
      cell: ({ row }) => vendedoras.find((x) => x.id === row.original.vendedora_id)?.nombre || (
        <Hint label={`Referencia de la vendedora: ${row.original.vendedora_id}`}>
          <span tabIndex={0} className="text-muted-foreground"
            aria-label={`Vendedora sin identificar. Referencia: ${row.original.vendedora_id}`}>
            Vendedora sin identificar
          </span>
        </Hint>
      ),
    },
    {
      id: "total", header: "Total MXN", meta: { width: COL_W.monto, align: "right", className: "font-semibold tabular-nums" },
      cell: ({ row }) => formatCurrency(Number(row.original.total_mxn), "MXN"),
    },
    {
      id: "fecha_pago", header: "Fecha pago", meta: { width: COL_W.fecha },
      cell: ({ row }) => row.original.fecha_pago
        ? formatDate(row.original.fecha_pago)
        : <span className="text-muted-foreground italic">pendiente</span>,
    },
    {
      id: "estado", header: "Estado", meta: { width: COL_W.estado, className: "text-body-sm" },
      cell: ({ row }) => accionesLiquidacion(row.original, effectiveRole).etiqueta,
    },
    {
      id: "referencia", header: "Referencia", meta: { width: COL_W.texto, className: "text-muted-foreground text-body-sm" },
      cell: ({ row }) => row.original.referencia ?? "—",
    },
    {
      id: "acciones", header: "", meta: { width: COL_W.ruta, align: "right" },
      cell: ({ row }) => {
        const l = row.original;
        const a = accionesLiquidacion(l, effectiveRole);
        if (!a.puedeAprobar && !a.puedePagar && !a.puedeCancelar) return null;
        return (
          <div className="flex justify-end gap-2">
            {a.puedeAprobar && (
              <Button size="sm" onClick={() => setAprobarOpen(l)}>
                <ShieldCheck className="h-4 w-4 mr-1" /> Aprobar
              </Button>
            )}
            {a.puedePagar && (
              <Button size="sm" variant="outline" onClick={() => setPagoOpen(l)}>
                <CheckCircle2 className="h-4 w-4 mr-1" /> Registrar pago
              </Button>
            )}
            {a.puedeCancelar && (
              <Button size="sm" variant="ghost" onClick={() => setCancelOpen(l)}>
                <Ban className="h-4 w-4 mr-1" /> Cancelar
              </Button>
            )}
          </div>
        );
      },
    },
  ]);


  return (
    <div className="space-y-4">
      {puedeGestionar && (
        <div className="flex justify-end">
          <Button onClick={() => setGenOpen(true)}>
            <Plus className="h-4 w-4 mr-2" /> Generar liquidación
          </Button>
        </div>
      )}

      {isError && (
        <ErrorStateInline
          title="No se pudieron cargar las liquidaciones"
          message={liquidaciones.length ? "Se muestra la última consulta disponible." : "Reintenta para consultar las liquidaciones."}
          onRetry={() => void refetch()} retrying={isFetching}
        />
      )}
      {(!isError || liquidaciones.length > 0) && <Card>
        <CardContent className="p-0">
          <ResponsiveDataTable
            columns={columns}
            data={origen ? liquidaciones.filter((row) => row.id === origen) : liquidaciones}
            isLoading={isLoading}
            rowKey={(l) => l.id}
            density={TABLE_DENSITY.embebida}
            emptyIcon={Receipt}
            emptyMessage="Sin liquidaciones registradas."
            mobileCard={(l) => (
              <LiquidacionMobileCard
                row={l}
                vendedoraNombre={vendedoras.find((x) => x.id === l.vendedora_id)?.nombre}
                acciones={accionesLiquidacion(l, effectiveRole)}
                onAprobar={setAprobarOpen}
                onPago={setPagoOpen}
                onCancelar={setCancelOpen}
              />
            )}
          />
        </CardContent>
      </Card>}

      <DialogGenerarLiquidacion open={genOpen} onOpenChange={setGenOpen} vendedoras={vendedoras} />
      <DialogRegistrarPagoLiquidacion
        open={!!pagoOpen}
        onOpenChange={(o) => !o && setPagoOpen(null)}
        liq={pagoOpen}
        vendedoraNombre={vendedoras.find((x) => x.id === pagoOpen?.vendedora_id)?.nombre}
      />
      <ConfirmActionDialog
        open={!!aprobarOpen}
        onOpenChange={(o) => { if (!o && !aprobar.isPending) setAprobarOpen(null); }}
        title={`¿Aprobar la liquidación ${aprobarOpen?.periodo ?? ""}?`}
        description={aprobarOpen
          ? `${vendedoras.find((x) => x.id === aprobarOpen.vendedora_id)?.nombre ?? "Vendedora sin identificar"} · ${formatCurrency(Number(aprobarOpen.total_mxn), "MXN")}. Al aprobarla, Contabilidad o Tesorería podrán registrar su pago.`
          : ""}
        confirmLabel="Aprobar"
        isPending={aprobar.isPending}
        onConfirm={() => {
          if (!aprobarOpen || aprobar.isPending) return;
          aprobar.mutate(aprobarOpen.id, { onSuccess: () => setAprobarOpen(null) });
        }}
      />
      <DialogCancelarLiquidacion
        open={!!cancelOpen}
        onOpenChange={(o) => !o && setCancelOpen(null)}
        liq={cancelOpen}
      />
    </div>
  );
}
