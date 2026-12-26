/**
 * Tabla "Presupuestado vs. Real" por concepto del bloque P&L.
 * Extraída de `TabPnl.tsx` en v13.56.2 (auditoría — paso 5).
 */
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead, DetailTableRow, DetailTableEmptyRow } from "@/components/shared/DetailTable";
import { TrendingDown, TrendingUp } from "lucide-react";
import { fmtPnl, pctPnl, deltaPnl } from "@/lib/formatters/pnl";
import type { PnlPorConcepto } from "@/features/embarques/services/pnlFinanciero";

interface Props {
  titulo: string;
  rows: PnlPorConcepto[];
  /** Si true, las desviaciones positivas (gastos > presupuesto) se marcan en rojo. */
  invertirAlerta: boolean;
}

export function PnlComparativaTable({ titulo, rows, invertirAlerta }: Props) {
  const totPresup = rows.reduce((a, r) => a + (r.presupuestado_mxn ?? 0), 0);
  const sumaReal = rows.reduce((a, r) => a + (r.real_mxn ?? NaN), 0);
  const totReal = Number.isFinite(sumaReal) ? sumaReal : null;
  const totDesv = totReal === null ? null : totReal - totPresup;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{titulo}</CardTitle>
      </CardHeader>
      <CardContent>
        <Table className="min-w-[540px]">
          <TableHeader>
            <TableRow>
              <DetailTableHead>Concepto</DetailTableHead>
              <DetailTableHead className="text-right">Presupuestado</DetailTableHead>
              <DetailTableHead className="text-right">Real</DetailTableHead>
              <DetailTableHead className="text-right">Δ MXN</DetailTableHead>
              <DetailTableHead className="text-right">Δ %</DetailTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <DetailTableEmptyRow colSpan={5} message="Sin datos" />
            )}
            {rows.map((r, idx) => {
              const conocido = r.real_mxn !== null && Number.isFinite(r.real_mxn);
              const d = deltaPnl(r.real_mxn ?? 0, r.presupuestado_mxn);
              const isBad = invertirAlerta ? d.abs > 0 : d.abs < 0;
              const Icon = d.abs >= 0 ? TrendingUp : TrendingDown;
              return (
                <DetailTableRow key={`${r.concepto}-${idx}`}>
                  <TableCell>{r.concepto}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtPnl(r.presupuestado_mxn)}</TableCell>
                  <TableCell className="text-right tabular-nums">{conocido ? fmtPnl(r.real_mxn!) : "No calculable"}</TableCell>
                  <TableCell className={`text-right tabular-nums ${!conocido ? "text-muted-foreground" : isBad ? "text-destructive" : "text-success"}`}>
                    <span className="inline-flex items-center gap-1 justify-end">
                      {conocido && <Icon className="h-3 w-3" />}
                      {conocido && Number.isFinite(d.abs) ? fmtPnl(d.abs) : "—"}
                    </span>
                  </TableCell>
                  <TableCell className={`text-right tabular-nums ${!conocido ? "text-muted-foreground" : isBad ? "text-destructive" : "text-success"}`}>
                    {conocido && r.presupuestado_mxn > 0 && Number.isFinite(d.pct) ? pctPnl(d.pct) : "—"}
                  </TableCell>
                </DetailTableRow>
              );
            })}
          </TableBody>
          {rows.length > 0 && (
            <TableFooter>
              <TableRow className="font-semibold border-t-2">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{fmtPnl(totPresup)}</TableCell>
                <TableCell className="text-right tabular-nums">{totReal === null ? "No calculable" : fmtPnl(totReal)}</TableCell>
                <TableCell className={`text-right tabular-nums ${totDesv === null ? "text-muted-foreground" : (invertirAlerta ? totDesv > 0 : totDesv < 0) ? "text-destructive" : "text-success"}`}>
                  {totDesv === null || !Number.isFinite(totDesv) ? "—" : fmtPnl(totDesv)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {totDesv !== null && totPresup > 0 && Number.isFinite((totDesv / totPresup) * 100) ? pctPnl((totDesv / totPresup) * 100) : "—"}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </CardContent>
    </Card>
  );
}
