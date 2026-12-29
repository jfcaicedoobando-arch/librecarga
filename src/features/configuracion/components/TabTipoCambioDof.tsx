import { CatalogQueryError } from "@/components/shared/CatalogQueryError";
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormField } from "@/components/shared/FormField";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Save, RefreshCw } from "lucide-react";
import { DataTable, defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { useHistorialTcDof, useUpsertTcDofManual } from "@/features/catalogos/hooks/useTipoCambioDof";
import type { TipoCambioDof } from "@/features/catalogos/services/tipoCambioDof";
import { formatDate } from "@/lib/formatters/dates";
import { formatNumber } from "@/lib/formatters";
import { todayLocalISO } from "@/lib/date/today";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { usePermissions } from "@/hooks/shared";

/** Formatea un TC con 4 decimales (convención Banxico/DOF). */
function fmtTc(valor: number | null): string {
  if (valor == null) return "—";
  return formatNumber(valor, { decimals: 4 });
}


/** Las filas anteriores a SIDOF podían guardar la determinación FIX. */
function publicacionUsd(fila: TipoCambioDof): string {
  if (fila.origen === "manual") return "No corresponde";
  const dia = fila.fecha_publicacion_usd;
  return fila.fuente === "sidof_158" && dia && dia < fila.fecha ? formatDate(dia) : "Sin verificar";
}

export default function TabTipoCambioDof() {
  const { data: historial = [], isLoading, isError, error, refetch, isFetching } = useHistorialTcDof(90);
  const upsert = useUpsertTcDofManual();
  // Ola 1: `tipos_cambio_dof` es catálogo GLOBAL de la plataforma; la captura
  // manual sólo la permite la RPC a super_admin (LC_TC_DOF_FORBIDDEN).
  const { isSuperAdmin } = usePermissions();

  const [fecha, setFecha] = useState(() => todayLocalISO());
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [usd, setUsd] = useState("");
  const [eur, setEur] = useState("");

  const ultimo = historial[0];

  const handleGuardar = () => {
    const usdNum = Number(usd);
    if (fechaInvalida || !fecha || !Number.isFinite(usdNum) || usdNum <= 0) return;
    const eurNum = Number(eur);
    upsert.mutate(
      { fecha, usdMxn: usdNum, eurMxn: Number.isFinite(eurNum) && eurNum > 0 ? eurNum : null },
      { onSuccess: () => { setUsd(""); setEur(""); } },
    );
  };

  const columns: ColumnDef<TipoCambioDof, unknown>[] = useMemo(
    () => defineColumns<TipoCambioDof>([
      { id: "fecha", header: "Aplica el", cell: ({ row }) => formatDate(row.original.fecha) },
      { id: "publicacion", header: "Publicación DOF · USD", cell: ({ row }) => publicacionUsd(row.original) },
      {
        id: "usd", header: "USD / MXN",
        meta: { className: "text-right tabular-nums", headerClassName: "text-right" },
        cell: ({ row }) => fmtTc(row.original.usd_mxn),
      },
      {
        id: "eur", header: "EUR / MXN",
        meta: { className: "text-right tabular-nums", headerClassName: "text-right" },
        cell: ({ row }) => fmtTc(row.original.eur_mxn),
      },
      {
        id: "origen", header: "Origen",
        meta: { className: "text-center", headerClassName: "text-center" },
        cell: ({ row }) => (
          <Badge variant={row.original.origen === "manual" ? "outline" : "secondary"}>
            {row.original.origen === "manual" ? "Manual" : "Automático"}
          </Badge>
        ),
      },
    ]),
    [],
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>Tipo de Cambio DOF</CardTitle>
            <CardDescription>
              Para USD se toma la última publicación del DOF anterior al día de aplicación.
              Una publicación puede aplicar varios días seguidos.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void refetch()} loading={isFetching}>
            {!isFetching && <RefreshCw className="size-4 mr-1" />} Actualizar
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!isError && ultimo && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border p-3">
              <p className="text-label text-muted-foreground">Última fecha de aplicación</p>
              <p className="text-body-sm font-medium">{formatDate(ultimo.fecha)}</p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-label text-muted-foreground">USD / MXN</p>
              <p className="text-kpi tabular-nums">{fmtTc(ultimo.usd_mxn)}</p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-label text-muted-foreground">EUR / MXN</p>
              <p className="text-kpi tabular-nums">{fmtTc(ultimo.eur_mxn)}</p>
            </div>
          </div>
        )}

        {isSuperAdmin ? (
          <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed p-3">
            <div className="w-full sm:w-auto space-y-1">
              <Label htmlFor="fecha-aplicacion-dof">Fecha de aplicación</Label>
              <DatePickerMx
                id="fecha-aplicacion-dof"
                aria-label="Fecha de aplicación del tipo de cambio"
                className="w-full sm:w-52 md:w-44"
                value={fecha}
                onChange={setFecha}
                onInvalidChange={setFechaInvalida}
                disabled={upsert.isPending}
              />
            </div>
            <FormField label="USD / MXN" className="space-y-1">
              <Input className="w-32" inputMode="decimal" placeholder="17.4312" value={usd} onChange={(e) => setUsd(e.target.value)} />
            </FormField>
            <FormField label="EUR / MXN" hint="opcional" className="space-y-1">
              <Input className="w-32" inputMode="decimal" placeholder="19.9389" value={eur} onChange={(e) => setEur(e.target.value)} />
            </FormField>
            <Button size="sm" onClick={handleGuardar} disabled={!usd || !fecha || fechaInvalida} loading={upsert.isPending}>
              {!upsert.isPending && <Save className="size-4 mr-1" />} Guardar captura manual
            </Button>
          </div>
        ) : (
          <p className="rounded-md border border-dashed p-3 text-body-sm text-muted-foreground">
            El tipo de cambio DOF es un catálogo compartido por toda la plataforma:
            sólo un super administrador puede capturarlo o corregirlo.
          </p>
        )}

        <div className="max-h-[calc(100dvh-24rem)] min-h-[280px] overflow-auto rounded-md border">
          <DataTable
            columns={columns}
            data={historial}
            isLoading={isLoading}
            isError={isError}
            errorState={<CatalogQueryError error={error} onRetry={() => void refetch()} retrying={isFetching} />}
            emptyMessage="Aún no hay publicaciones registradas"
            rowKey={(t) => t.fecha}
            density={TABLE_DENSITY.embebida}
          />
        </div>
        {!isLoading && !isError && <p className="text-label text-muted-foreground">{historial.length} registros en el historial.</p>}
      </CardContent>
    </Card>
  );
}
