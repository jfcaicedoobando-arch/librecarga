/** Comisiones de brokers: devengado por broker, liquidación mensual, aprobación y pago. */
import { useState } from "react";
import { useLocalPagination } from "@/hooks/shared/useLocalPagination";
import SearchInput from "@/components/shared/SearchInput";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DataTable, defineColumns } from "@/components/shared/DataTable";
import { moneyColumn } from "@/components/shared/dataTable/columnBuilders";
import { ReasonDialog } from "@/components/shared/ReasonDialog";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { formatCurrency } from "@/lib/formatters/numbers";
import { hoyMx, ymMx } from "@/lib/date/mx";
import type { LiquidacionBroker, ResumenComisionBroker } from "@/features/admin/services/brokers";
import {
  useAprobarLiquidacionBroker, useLiquidacionesBroker, useLiquidarBroker, usePagarLiquidacionBroker, useRecalcularComisionesBroker, useResumenComisionesBroker,
} from "@/features/admin/hooks/useBrokerComisiones";

const mxn = (n: number) => formatCurrency(Number(n), "MXN");

export function BrokersComisiones() {
  const [periodo, setPeriodo] = useState(ymMx);
  const [periodoInvalido, setPeriodoInvalido] = useState(false);
  const [pagar, setPagar] = useState<string | null>(null);
  const [aprobar, setAprobar] = useState<LiquidacionBroker | null>(null);
  const [liquidarTarget, setLiquidarTarget] = useState<ResumenComisionBroker | null>(null);
  const resumen = useResumenComisionesBroker();
  const liqs = useLiquidacionesBroker();
  const [busqueda, setBusqueda] = useState("");
  const filtro = busqueda.trim().toLocaleLowerCase("es");
  const coincide = (fila: { broker: string }) => fila.broker.toLocaleLowerCase("es").includes(filtro);
  const cartera = useLocalPagination((resumen.data ?? []).filter(coincide), 50);
  const documentos = useLocalPagination((liqs.data ?? []).filter(coincide), 50);
  const liquidar = useLiquidarBroker();
  const pago = usePagarLiquidacionBroker();
  const aprobacion = useAprobarLiquidacionBroker();
  const recalcular = useRecalcularComisionesBroker();
  const liquidaciones = defineColumns<LiquidacionBroker>([
    { id: "broker", accessorKey: "broker", header: "Broker" },
    { id: "periodo", accessorKey: "periodo", header: "Mes" },
    moneyColumn({ id: "total", header: "Liquidación", accessor: (r) => Number(r.total_mxn) }),
    { id: "estado", header: "Estado", cell: ({ row: { original: l } }) => {
      if (l.estado === "Pagado") return "Pagada · Por recuperar " + mxn(l.recuperar_mxn);
      if (l.revision) return "Revisar partidas antes de pagar";
      if (!l.aprobada) return <Button size="sm" variant="outline" onClick={() => setAprobar(l)}>Aprobar</Button>;
      return <Button size="sm" onClick={() => setPagar(l.id)}>Marcar pagada</Button>;
    } },
  ]);
  const columns = defineColumns<ResumenComisionBroker>([
    { id: "broker", accessorKey: "broker", header: "Broker" },
    moneyColumn({ id: "devengado", header: "Devengado", accessor: (r) => Number(r.devengado_mxn) }),
    moneyColumn({ id: "liquidado", header: "Liquidado por pagar", accessor: (r) => Number(r.liquidado_pendiente_mxn) }),
    moneyColumn({ id: "pagado", header: "Pagado", accessor: (r) => Number(r.pagado_mxn) }),
    { id: "acciones", header: "Acciones", enableSorting: false, meta: { align: "right" },
      cell: ({ row: { original: r } }) => (
        <Button size="sm" variant="outline" disabled={Number(r.devengado_mxn) <= 0 || !periodo || periodoInvalido || liquidar.isPending}
          onClick={() => setLiquidarTarget(r)}>Liquidar mes</Button>
      ) },
  ]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <SectionHeading as="h3" variant="subsection">Comisiones de brokers</SectionHeading>
        <div className="flex flex-wrap items-end gap-2">
        <Button size="sm" variant="outline" loading={recalcular.isPending} onClick={() => recalcular.mutate()}>
          Recalcular no liquidadas
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="broker-periodo">Mes a liquidar</Label>
          <MonthPickerMx
            id="broker-periodo"
            title="Mes a liquidar"
            className="w-full sm:w-48 md:w-40"
            value={periodo}
            onChange={setPeriodo}
            onInvalidChange={setPeriodoInvalido}
            disabled={liquidar.isPending}
          />
        </div>
        </div>
      </div>
      <SearchInput value={busqueda} placeholder="Buscar por broker…" aria-label="Buscar por broker"
        onChange={(texto) => {
          setBusqueda(texto);
          cartera.pagination.onPageChange(0);
          documentos.pagination.onPageChange(0);
        }} />
      <DataTable columns={columns} data={cartera.pageRows} pagination={cartera.pagination} rowKey={(r) => r.broker_id}
        isLoading={resumen.isLoading} isError={resumen.isError} onRetry={resumen.refetch}
        emptyMessage={filtro ? "Ningún broker coincide con la búsqueda." : "Aún no hay comisiones de brokers."} />
      <SectionHeading as="h3" variant="subsection">Liquidaciones pendientes y recuperaciones ({documentos.pagination.total})</SectionHeading>
      <DataTable columns={liquidaciones} data={documentos.pageRows} pagination={documentos.pagination} rowKey={(r) => r.id}
        isLoading={liqs.isLoading} isError={liqs.isError} onRetry={liqs.refetch}
        emptyMessage="Sin liquidaciones pendientes ni recuperaciones." />
      <ConfirmActionDialog
        open={!!liquidarTarget}
        onOpenChange={(o) => { if (!o && !liquidar.isPending) setLiquidarTarget(null); }}
        title={`¿Liquidar el mes ${periodo} para ${liquidarTarget?.broker ?? "este broker"}?`}
        description={liquidarTarget ? `Se generará una liquidación por ${mxn(liquidarTarget.devengado_mxn)} de comisiones devengadas.` : ""}
        confirmLabel="Liquidar mes"
        isPending={liquidar.isPending}
        onConfirm={() => {
          if (!liquidarTarget || liquidar.isPending) return;
          liquidar.mutate({ brokerId: liquidarTarget.broker_id, periodo }, { onSuccess: () => setLiquidarTarget(null) });
        }}
      />
      <ConfirmActionDialog
        open={!!aprobar}
        onOpenChange={(o) => { if (!o && !aprobacion.isPending) setAprobar(null); }}
        title={`¿Aprobar la liquidación de ${aprobar?.broker ?? "este broker"}?`}
        description={aprobar ? `Mes ${aprobar.periodo} por ${mxn(aprobar.total_mxn)}. Al aprobarla, Administración, Contabilidad o Tesorería podrán registrar su pago.` : ""}
        confirmLabel="Aprobar"
        isPending={aprobacion.isPending}
        onConfirm={() => {
          if (!aprobar || aprobacion.isPending) return;
          aprobacion.mutate(aprobar.id, { onSuccess: () => setAprobar(null) });
        }}
      />
      <ReasonDialog open={!!pagar} onOpenChange={(o) => { if (!o && !pago.isPending) setPagar(null); }}
        title="Registrar pago de liquidación" description="Se registra con fecha de hoy. Para vincular el cargo en LibrePaq usa la referencia exacta del estado de cuenta."
        label="Referencia del pago" placeholder="SPEI / transferencia" confirmLabel="Marcar pagada" minLength={3}
        pending={pago.isPending}
        onConfirm={async (ref) => {
          if (!pagar || pago.isPending) return;
          try {
            await pago.mutateAsync({ id: pagar, fecha: hoyMx(), referencia: ref });
            setPagar(null);
          } catch {
            // El hook informa el error y conserva el diálogo para reintentar.
          }
        }} />
    </section>
  );
}
