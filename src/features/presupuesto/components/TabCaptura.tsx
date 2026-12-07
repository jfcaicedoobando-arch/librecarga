/**
 * Tab Captura: grid editable categorías × 12 meses con upsert por celda.
 *
 * Excepción documentada al guardrail `no-raw-table` (Ola F, punto 8): grid
 * de inputs editables por celda (categoría × mes) con columna y fila de
 * totales sticky — patrón no soportado por `<DataTable />`. Se homologa
 * usando `Table`/`TableHeader`/`TableBody` (de `ui/table`) en vez de un
 * `<table>` crudo, para compartir estilos base con el resto del ERP.
 */
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, FolderPlus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/shared/skeletons";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableCell } from "@/components/ui/table";
import { DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import {
  usePresupuestoCategorias,
  usePresupuestoMensualAnio,
  useUpsertCeldaPresupuesto,
} from "@/features/presupuesto/hooks";
import { seedCategoriasDefault } from "@/features/presupuesto/services";
import { formatCurrency } from "@/lib/formatters/numbers";

import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
const MESES_LABEL = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];

interface Props { anio: number; onAnioChange: (a: number) => void }

export function TabCaptura({ anio, onAnioChange }: Props) {
  const { user } = useAuth();
  const { organizationId } = useOrganization();
  const cats = usePresupuestoCategorias(true);
  const presup = usePresupuestoMensualAnio(anio);
  const upsert = useUpsertCeldaPresupuesto();

  const matriz = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of presup.data ?? []) {
      map.set(`${r.categoria_id}|${r.periodo}`, Number(r.monto_mxn));
    }
    return map;
  }, [presup.data]);

  const [draft, setDraft] = useState<Record<string, string>>({});
  const [seeding, setSeeding] = useState(false);

  const handleSeed = async () => {
    if (!organizationId || seeding) return;
    setSeeding(true);
    try {
      await seedCategoriasDefault(organizationId);
      notifySuccess(undefined, { title: "Categorías por defecto creadas" });
      await cats.refetch();
    } catch (e) {
      notifyError(undefined, { title: "No se pudieron crear las categorías por defecto", description: getErrorMessage(e), error: e, method: "FEATURES_PRESUPUESTO_COMPONENTS_TABCAPTURA_SEED" });
    } finally {
      setSeeding(false);
    }
  };

  if (cats.isError || presup.isError) {
    return (
      <ErrorStateInline
        title="No se pudo cargar el presupuesto"
        message="Reintenta para consultar los montos y continuar la captura."
        retrying={cats.isFetching || presup.isFetching}
        onRetry={() => { if (cats.isError) void cats.refetch(); if (presup.isError) void presup.refetch(); }}
      />
    );
  }

  if (cats.isLoading || presup.isLoading) return <CardSkeleton lines={8} />;

  if ((cats.data ?? []).length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyStateInline
            icon={FolderPlus}
            message="No hay categorías presupuestales activas"
            hint="Crea las 6 categorías por defecto para iniciar la captura del presupuesto mensual."
            action={organizationId ? { label: seeding ? "Creando…" : "Crear 6 categorías por defecto", onClick: () => void handleSeed() } : undefined}
          />
        </CardContent>
      </Card>
    );
  }

  const handleBlur = async (categoria_id: string, periodo: string) => {
    const key = `${categoria_id}|${periodo}`;
    const raw = draft[key];
    if (!organizationId || raw === undefined) return;
    const limpiarDraft = () => setDraft((d) => {
      if (d[key] !== raw) return d;
      const next = { ...d };
      delete next[key];
      return next;
    });
    const monto = Number(raw);
    if (!Number.isFinite(monto) || monto < 0) {
      notifyError(undefined, { title: "Monto inválido", method: "FEATURES_PRESUPUESTO_COMPONENTS_TABCAPTURA_1" });
      return;
    }
    const almacenado = matriz.get(key);
    if (almacenado === monto || (almacenado === undefined && raw === "")) {
      limpiarDraft();
      return;
    }
    try {
      await upsert.mutateAsync({
        categoria_id, periodo, monto_mxn: monto,
        organization_id: organizationId, creado_por: user?.id ?? null,
      });
      limpiarDraft();
    } catch (e) {
      notifyError(undefined, { title: "No se pudo guardar el presupuesto", description: getErrorMessage(e), error: e, method: "FEATURES_PRESUPUESTO_COMPONENTS_TABCAPTURA_2" });
    }
  };

  const totalesCol = MESES_LABEL.map((_, i) => {
    const periodo = `${anio}-${String(i + 1).padStart(2, "0")}`;
    return (cats.data ?? []).reduce((acc, c) => acc + (matriz.get(`${c.id}|${periodo}`) ?? 0), 0);
  });

  return (
    <Card>
      <CardContent className="p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" aria-label="Año anterior" onClick={() => onAnioChange(anio - 1)}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="font-semibold w-16 text-center tabular-nums">{anio}</span>
          <Button type="button" variant="outline" size="sm" aria-label="Año siguiente" onClick={() => onAnioChange(anio + 1)}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <p className="text-body-sm text-muted-foreground ml-3">
            Captura el presupuesto mensual por categoría. Autosave al salir del campo.
          </p>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <DetailTableRow hoverable={false}>
                <DetailTableHead className="sticky left-0 z-10 bg-muted">Categoría</DetailTableHead>
                {MESES_LABEL.map((m) => <DetailTableHead key={m} className="text-right">{m}</DetailTableHead>)}
                <DetailTableHead className="text-right">Total año</DetailTableHead>
              </DetailTableRow>
            </TableHeader>
            <TableBody>
              {(cats.data ?? []).map((c, i) => {
                const totalRow = MESES_LABEL.reduce((acc, _, mi) => {
                  const periodo = `${anio}-${String(mi + 1).padStart(2, "0")}`;
                  return acc + (matriz.get(`${c.id}|${periodo}`) ?? 0);
                }, 0);
                const par = i % 2 === 1;
                return (
                  <DetailTableRow key={c.id} className={par ? "bg-muted/20" : undefined}>
                    <TableCell className={`py-1 font-medium sticky left-0 z-10 ${par ? "bg-muted" : "bg-background"}`}>{c.nombre}</TableCell>
                    {MESES_LABEL.map((_, mi) => {
                      const periodo = `${anio}-${String(mi + 1).padStart(2, "0")}`;
                      const key = `${c.id}|${periodo}`;
                      const val = draft[key] ?? String(matriz.get(key) ?? "");
                      return (
                        <TableCell key={mi} className="p-1">
                          <Input
                            type="number" step="0.01" min={0} inputMode="decimal"
                            aria-label={`Monto de ${c.nombre} para ${periodo}`}
                            className="h-8 min-w-[84px] text-right tabular-nums px-1"
                            value={val}
                            onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                            onBlur={() => void handleBlur(c.id, periodo)}
                          />
                        </TableCell>
                      );
                    })}
                    <TableCell className="py-1 text-right font-semibold tabular-nums">{formatCurrency(totalRow, "MXN")}</TableCell>
                  </DetailTableRow>
                );
              })}
              <DetailTableRow hoverable={false} className="bg-muted/50 font-semibold">
                <TableCell className="sticky left-0 bg-muted/80">Total mes</TableCell>
                {totalesCol.map((t, i) => (
                  <TableCell key={i} className="text-right tabular-nums">{formatCurrency(t, "MXN")}</TableCell>
                ))}
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(totalesCol.reduce((a, b) => a + b, 0), "MXN")}
                </TableCell>
              </DetailTableRow>
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
