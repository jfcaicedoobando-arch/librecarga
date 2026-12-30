/**
 * Página: catálogo de agentes aduanales (nombre completo + patente).
 * Alimenta el embarque y la carta encomienda. No se eliminan: se desactivan.
 */
import { useCallback, useMemo, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import SearchInput from "@/components/shared/SearchInput";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { sortByString } from "@/components/shared/dataTable/sortingFns";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { useLocalPagination } from "@/hooks/shared";
import { useAgenteAduanalMutations, useAgentesAduanales } from "@/features/costeo/hooks/useAgentesAduanales";
import {
  patenteValida,
  type AgenteAduanal,
  type AgenteAduanalInput,
} from "@/features/costeo/services/agentesAduanales";
import { AgenteAduanalFormDialog } from "@/features/costeo/components/AgenteAduanalFormDialog";

const EMPTY: AgenteAduanalInput = { nombre_completo: "", patente: "", activo: true };

const EstadoBadge = ({ activo }: { activo: boolean }) => (
  <Badge variant={activo ? "default" : "neutral"}>{activo ? "Activo" : "Inactivo"}</Badge>
);

export default function CosteoAgentesAduanales() {
  useDocumentTitle("Agentes aduanales");
  const { data: agentes = [], isLoading, isError, refetch } = useAgentesAduanales();
  const { crear, actualizar } = useAgenteAduanalMutations();
  const [open, setOpen] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [form, setForm] = useState<AgenteAduanalInput>(EMPTY);
  const [formInicial, setFormInicial] = useState<AgenteAduanalInput>(EMPTY);
  const [intentoEnvio, setIntentoEnvio] = useState(false);
  const [search, setSearch] = useState("");
  const isPending = crear.isPending || actualizar.isPending;

  const filtrados = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return agentes;
    return agentes.filter((a) => a.nombre_completo.toLowerCase().includes(q) || a.patente.includes(q));
  }, [agentes, search]);
  const { pageRows, pagination } = useLocalPagination(filtrados, 25);

  const abrir = useCallback((agente: AgenteAduanal | null) => {
    const inicial = agente
      ? { nombre_completo: agente.nombre_completo, patente: agente.patente, activo: agente.activo }
      : EMPTY;
    setEditandoId(agente?.id ?? null);
    setForm(inicial);
    setFormInicial(inicial);
    setIntentoEnvio(false);
    setOpen(true);
  }, []);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntentoEnvio(true);
    if (!form.nombre_completo.trim() || !patenteValida(form.patente) || isPending) return;
    try {
      if (editandoId) await actualizar.mutateAsync({ id: editandoId, input: form });
      else await crear.mutateAsync(form);
      setOpen(false);
    } catch {
      // onError del hook ya muestra la notificación; el diálogo sigue abierto.
    }
  };

  const columns = useMemo<ColumnDef<AgenteAduanal, unknown>[]>(
    () => defineColumns<AgenteAduanal>([
      {
        id: "nombre", header: "Nombre completo", accessorFn: (a) => a.nombre_completo,
        sortFn: sortByString((a) => a.nombre_completo), enableSorting: true,
        meta: { sticky: true, className: "font-medium" },
      },
      {
        id: "patente", header: "Patente", accessorFn: (a) => a.patente,
        sortFn: sortByString((a) => a.patente), enableSorting: true,
        meta: { className: "font-mono tabular-nums" },
      },
      { id: "activo", header: "Estado", accessorFn: (a) => a.activo, cell: ({ row }) => <EstadoBadge activo={row.original.activo} /> },
      {
        id: "acciones", header: "", meta: { width: "w-12", align: "right" },
        cell: ({ row }) => (
          <Button
            size="icon" variant="ghost" aria-label={`Editar ${row.original.nombre_completo}`}
            onClick={(e) => { e.stopPropagation(); abrir(row.original); }}
          >
            <Pencil className="size-4" />
          </Button>
        ),
      },
    ]),
    [abrir],
  );

  return (
    <PageContainer>
      <PageHeader
        title="Agentes aduanales"
        description={isLoading
          ? "Agentes aduanales y su número de patente."
          : `${agentes.length} agente${agentes.length === 1 ? "" : "s"} · Se eligen en el embarque y aparecen en la carta encomienda.`}
        actions={<Button onClick={() => abrir(null)}><Plus className="size-4 mr-2" />Nuevo agente aduanal</Button>}
      />
      <Card>
        <CardContent className="p-4">
          <SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre o patente…" />
        </CardContent>
      </Card>
      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <Card>
          <ResponsiveDataTable<AgenteAduanal>
            columns={columns}
            data={pageRows}
            rowKey={(a) => a.id}
            isLoading={isLoading}
            pagination={pagination}
            emptyMessage="Sin agentes aduanales registrados."
            emptyState={agentes.length > 0 && search.trim()
              ? <EmptyStateInline message="No hay agentes aduanales que coincidan con la búsqueda."
                  action={{ label: "Limpiar búsqueda", onClick: () => setSearch("") }} />
              : undefined}
            onRowClick={abrir}
            mobileCard={(a) => (
              <div className="space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-body break-words">{a.nombre_completo}</span>
                  <EstadoBadge activo={a.activo} />
                </span>
                <span className="block text-body-sm text-muted-foreground">Patente {a.patente}</span>
              </div>
            )}
          />
        </Card>
      )}
      <AgenteAduanalFormDialog
        open={open}
        onOpenChange={setOpen}
        editando={!!editandoId}
        form={form}
        setForm={setForm}
        intentoEnvio={intentoEnvio}
        isDirty={JSON.stringify(form) !== JSON.stringify(formInicial)}
        isPending={isPending}
        onSubmit={handleGuardar}
      />
    </PageContainer>
  );
}
