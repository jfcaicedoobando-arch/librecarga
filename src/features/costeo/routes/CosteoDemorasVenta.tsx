/**
 * Tabulador de venta de demoras al cliente.
 * v13.172.16: migrado de `<Table>` crudo a `DataTable` para unificar look & feel.
 */
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { Plus, Trash2 } from "lucide-react";
import { useDemorasVenta, useDemorasVentaMutations } from "@/features/costeo/hooks/useDemorasVenta";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import type { DemoraVentaTarifaInput } from "@/features/costeo/services/demorasVenta";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { ConfirmDeleteAlert } from "@/features/costeo/components/ConfirmDeleteAlert";
import { NuevaTarifaDemoraDialog } from "@/features/costeo/components/NuevaTarifaDemoraDialog";
import { todayLocalISO } from "@/lib/date/today";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { crearColumnasDemorasVenta } from "./CosteoDemorasVentaColumns";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useDocumentTitle } from "@/hooks/shared";
import { useLocalPagination } from "@/hooks/shared/useLocalPagination";
import { Timer } from "lucide-react";
import {
  camposRequeridosDemoraValidos, campoVigenciaDemoraInvalido, validarTramoDias, validarSinSolape,
} from "./costeoDemorasVentaValidacion";

const today = () => todayLocalISO();
const EMPTY: DemoraVentaTarifaInput = {
  tipo_contenedor_id: "",
  desde_dia: 1,
  hasta_dia: null,
  monto_por_dia_usd: 0,
  vigente_desde: today(),
  vigente_hasta: null,
  notas: null,
};

export default function CosteoDemorasVenta() {
  useDocumentTitle("Tarifa demoras (venta)");
  const { data: tarifas = [], isLoading, isError, refetch } = useDemorasVenta();
  const { pageRows, pagination } = useLocalPagination(tarifas, 50);
  const { crear, eliminar } = useDemorasVentaMutations();
  const { data: tipos = [] } = useTiposContenedor();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<DemoraVentaTarifaInput>(EMPTY);
  const [aEliminar, setAEliminar] = useState<string | null>(null);
  const [intentoEnvio, setIntentoEnvio] = useState(false);

  const tipoMap = useMemo(() => new Map(tipos.map((t) => [t.id, t.code || t.name])), [tipos]);
  const vigenciaInvalida = campoVigenciaDemoraInvalido(form);
  const canSubmit = camposRequeridosDemoraValidos(form) && !vigenciaInvalida;

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntentoEnvio(true);
    if (!canSubmit) return;
    if (!validarTramoDias(form)) return;
    if (!validarSinSolape(tarifas, form)) return;
    await crear.mutateAsync(form);
    setForm(EMPTY);
    setIntentoEnvio(false);
    setOpen(false);
  };

  const tipoInvalido = intentoEnvio && !form.tipo_contenedor_id;

  const columns = useMemo(
    () => crearColumnasDemorasVenta(tipoMap, (id) => setAEliminar(id)),
    [tipoMap],
  );

  return (
    <PageContainer>
      <PageHeader
        title="Tarifa demoras (venta)"
        description="Tabulador escalonado en USD que se le cobra al cliente por días excedidos. Independiente del costo de la naviera."
        actions={
          <Button onClick={() => { setIntentoEnvio(false); setOpen(true); }}>
            <Plus className="size-4 mr-2" />Nueva tarifa
          </Button>
        }
      />

      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : isLoading ? (
        <ListSkeleton rows={5} variant="table" />
      ) : (
        <Card>
          <ResponsiveDataTable
            columns={columns}
            data={pageRows}
            pagination={pagination}
            rowKey={(t) => t.id}
            density={TABLE_DENSITY.listado}
            emptyState={
              <EmptyStateInline icon={Timer} message="Sin tarifas. Crea la primera." className="py-6" />
            }
            mobileCard={(t) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-body font-medium">{tipoMap.get(t.tipo_contenedor_id) ?? "—"}</p>
                  <p className="text-body-sm tabular-nums text-muted-foreground">
                    Días {t.desde_dia}–{t.hasta_dia ?? "∞"} · {formatCurrency(Number(t.monto_por_dia_usd), "USD")}/día
                  </p>
                  <p className="text-label tabular-nums text-muted-foreground">
                    {formatDate(t.vigente_desde)} – {t.vigente_hasta ? formatDate(t.vigente_hasta) : "Sin fin"}
                  </p>
                </div>
                <Button size="icon" variant="ghost" onClick={() => setAEliminar(t.id)} aria-label="Eliminar tarifa de demoras">
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            )}
          />
        </Card>
      )}

      <NuevaTarifaDemoraDialog
        open={open}
        onOpenChange={setOpen}
        form={form}
        setForm={setForm}
        tipos={tipos}
        isPending={crear.isPending}
        canSubmit={canSubmit}
        tipoInvalido={tipoInvalido}
        vigenciaInvalida={vigenciaInvalida}
        onSubmit={handleGuardar}
      />

      <ConfirmDeleteAlert
        open={!!aEliminar}
        onOpenChange={(o) => !o && setAEliminar(null)}
        title="¿Eliminar tarifa de demoras?"
        description="Esta acción no se puede deshacer."
        pending={eliminar.isPending}
        onConfirm={() => {
          if (aEliminar) {
            eliminar.mutate(aEliminar, { onSuccess: () => setAEliminar(null) });
          }
        }}
      />
    </PageContainer>
  );
}
