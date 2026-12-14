import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead } from "@/components/shared/DetailTable";
import { formatCurrency } from "@/lib/formatters";
import { Receipt } from "lucide-react";

import { conceptosDeSnapshot } from "@/lib/financial/conceptosSnapshot";

interface Props {
  snapshot: unknown;
  moneda: string;
  /** B-104: sin PDF disponible no se invita a "consultar el PDF". */
  pdfDisponible: boolean;
}

export default function PortalFacturaConceptosTable({ snapshot, moneda, pdfDisponible }: Props) {
  const conceptos = conceptosDeSnapshot(snapshot);

  if (conceptos.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Desglose</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
            <Receipt className="h-8 w-8 mb-2 opacity-50" />
            <p className="text-body">Esta factura no incluye un desglose detallado.</p>
            {pdfDisponible && (
              <p className="text-body-sm mt-1">Consulta el PDF para más información.</p>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Desglose</CardTitle>
      </CardHeader>
      <CardContent>
        {/* Mobile: cards */}
        <div className="md:hidden space-y-2">
          {conceptos.map((c, i) => {
            const descripcion = c.descripcion ?? c.concepto ?? "—";
            const importe = c.importe ?? c.total ?? 0;
            return (
              <div key={i} className="rounded-lg border p-3">
                <p className="text-body font-medium">{descripcion}</p>
                <div className="flex justify-between mt-2 text-body-sm text-muted-foreground">
                  <span>Cant: {c.cantidad ?? 1}</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {formatCurrency(importe, moneda)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop: table */}
        <div className="hidden md:block">
          <Table className="min-w-[560px]">
            <TableHeader>
              <TableRow>
                <DetailTableHead>Concepto</DetailTableHead>
                <DetailTableHead className="text-right w-20">Cant.</DetailTableHead>
                <DetailTableHead className="text-right w-32">P. Unitario</DetailTableHead>
                <DetailTableHead className="text-right w-32">Importe</DetailTableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {conceptos.map((c, i) => {
                const descripcion = c.descripcion ?? c.concepto ?? "—";
                const precio = c.precio_unitario ?? c.precio ?? 0;
                const importe = c.importe ?? c.total ?? 0;
                return (
                  <TableRow key={i}>
                    <TableCell>{descripcion}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.cantidad ?? 1}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(precio, moneda)}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{formatCurrency(importe, moneda)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
