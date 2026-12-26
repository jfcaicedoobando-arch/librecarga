/**
 * Sección "Origen de costos" del detalle de embarque.
 *
 * Muestra cómo se generó la columna "Cotizado" del embarque:
 *  - Tarifa originalmente cotizada
 *  - Tarifa efectivamente aplicada al crear el embarque
 *  - Decisión tomada por operaciones (sin_cambios, refrescada, sustituida,
 *    mantenida_por_operaciones, reaprobada_ventas)
 *  - Snapshot del delta capturado al momento de la conversión
 */
import { cambiosInformativos as extraerCambios, type CambioTarifa as DeltaConcepto } from "../domain/deltaTarifas";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { GitBranch } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { useTarifasResumen } from "@/features/costeo/hooks/useTarifasResumen";
import type { TarifaResumen } from "@/features/costeo/services/tarifas";
import { destinoDe, etiquetaRutaCompleta, origenDe } from "@/features/costeo";

import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead } from "@/components/shared/DetailTable";
import { Hint } from "@/components/shared/Hint";
type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

const DECISION_LABEL: Record<string, { label: string; variant: BadgeVariant }> = {
  sin_cambios:               { label: "Sin cambios",                    variant: "secondary" },
  mantenida_por_operaciones: { label: "Mantenida por operaciones",      variant: "outline"   },
  refrescada:                { label: "Refrescada (tarifa vigente)",    variant: "default"   },
  sustituida:                { label: "Sustituida (otra tarifa)",       variant: "default"   },
  reaprobada_ventas:         { label: "Re-aprobada por ventas",         variant: "default"   },
};


interface Props {
  tarifaIdOriginal: string | null | undefined;
  tarifaIdAplicada: string | null | undefined;
  decision: string | null | undefined;
  deltaJsonb: unknown;
  revalidadaEn: string | null | undefined;
}


function fmtDeltaMonto(valor: number | null | undefined, moneda?: string): string {
  if (valor == null) return "—";
  return moneda ? formatCurrency(valor, moneda) : String(valor);
}

function DeltaTable({ cambios }: { cambios: DeltaConcepto[] }) {
  const sufijo = cambios.length === 1 ? "" : "s";
  return (
    <div className="border rounded-md overflow-hidden">
      <p className="px-3 py-1.5 text-overline bg-muted/50 text-muted-foreground">
        Snapshot del delta al convertir ({cambios.length} concepto{sufijo})
      </p>
      <Table className="w-full min-w-[540px] text-body-sm">
        <TableHeader className="bg-muted/30">
          <TableRow className="text-left">
            <DetailTableHead>Concepto</DetailTableHead>
            <DetailTableHead className="text-right">Cotizado</DetailTableHead>
            <DetailTableHead className="text-right">Vigente</DetailTableHead>
            <DetailTableHead className="text-right">Δ%</DetailTableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cambios.map((c, i) => (
            <TableRow key={`${c.concepto ?? "x"}-${i}`} className="border-t">
              <TableCell>{c.concepto ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtDeltaMonto(c.monto_anterior, c.moneda)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtDeltaMonto(c.monto_actual, c.moneda)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {c.delta_pct == null ? "—" : `${c.delta_pct}%`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function OrigenCostosSection({
  tarifaIdOriginal, tarifaIdAplicada, decision, deltaJsonb, revalidadaEn,
}: Props) {
  // Si no hay datos de revalidación (embarques viejos), no mostramos la sección.
  if (!decision && !tarifaIdOriginal && !tarifaIdAplicada) return null;

  const meta = decision
    ? DECISION_LABEL[decision] ?? { label: decision, variant: "outline" as const }
    : null;
  const cambios = extraerCambios(deltaJsonb);
  const mismaTarifa = !!tarifaIdOriginal && tarifaIdOriginal === tarifaIdAplicada;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-muted-foreground" />
          Origen de costos
        </CardTitle>
        <CardDescription className="text-body-sm">
          Decisión aplicada al convertir la cotización en este embarque.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-body">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Decisión:</span>
          {meta ? <Badge variant={meta.variant}>{meta.label}</Badge> : <span className="text-muted-foreground">—</span>}
          {revalidadaEn && (
            <span className="text-body-sm text-muted-foreground">· {formatDate(revalidadaEn, "dd/MM/yyyy HH:mm")}</span>
          )}
        </div>

        {mismaTarifa && decision === "sin_cambios" ? (
          <TarifaChip
            label="Tarifa cotizada y aplicada"
            id={tarifaIdAplicada ?? null}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <TarifaChip label="Tarifa cotizada" id={tarifaIdOriginal ?? null} />
            <TarifaChip
              label="Tarifa aplicada"
              id={tarifaIdAplicada ?? null}
              suffix={mismaTarifa ? "(misma)" : undefined}
            />
          </div>
        )}

        {cambios.length > 0 && <DeltaTable cambios={cambios} />}
      </CardContent>
    </Card>
  );
}

function TarifaChip({
  label,
  id,
  suffix,
}: {
  label: string;
  id: string | null;
  suffix?: string;
}) {
  const { data: resumenes } = useTarifasResumen([id]);
  const resumen: TarifaResumen | undefined = id ? resumenes?.[id] : undefined;

  return (
    <Hint label={id ?? undefined}>
    <div className="p-2 rounded border bg-muted/30">
      <p className="text-overline text-muted-foreground">{label}</p>
      {!id ? (
        <p className="text-body-sm text-muted-foreground">—</p>
      ) : resumen ? (
        <>
          <p className="text-body font-medium">
            {resumen.naviera_nombre} · {etiquetaRutaCompleta(origenDe(resumen), destinoDe(resumen))}
            {suffix && <span className="ml-2 text-label font-normal text-muted-foreground">{suffix}</span>}
          </p>
          <p className="text-label text-muted-foreground">
            {resumen.tipo_contenedor_nombre}
            {resumen.vigente_desde && resumen.vigente_hasta && (
              <>
                {" · Vigencia "}
                {formatDate(resumen.vigente_desde, "dd/MM/yy")} – {formatDate(resumen.vigente_hasta, "dd/MM/yy")}
              </>
            )}
          </p>
        </>
      ) : (
        <p className="text-body-sm text-muted-foreground">
          Tarifa no encontrada <span className="font-mono">…{id.slice(-8)}</span>
        </p>
      )}
    </div>
    </Hint>
  );
}
