import { StatusBadge } from "@/components/shared/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Link } from "lucide-react";

import { formatNumber } from "@/lib/formatters";
import { DataTable, defineColumns } from "@/components/shared/DataTable";
// Exenta de no-restricted-imports vía eslint.config.js allowlist: render row custom para sub-tabla de embarques relacionados.
import { DataTableTotalsRow } from "@/components/shared/dataTable/DataTableTotalsRow";
import { useEmbarquesRelacionados } from "@/features/embarques/hooks";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";

type RelacionadoRow = ReturnType<typeof useEmbarquesRelacionados>["data"] extends (infer U)[] | undefined ? U : never;

interface Props {
  embarqueId: string;
  blMaster: string | null;
  relacionados: RelacionadoRow[];
}

export function EmbarquesRelacionadosCard({ embarqueId, blMaster, relacionados }: Props) {
  const totalPeso = relacionados.reduce((s, r) => s + (Number(r.peso_kg) || 0), 0);
  const totalVol = relacionados.reduce((s, r) => s + (Number(r.volumen_m3) || 0), 0);
  const totalPiezas = relacionados.reduce((s, r) => s + (Number(r.piezas) || 0), 0);
  const ordenados = [...relacionados].sort((a, b) =>
    a.id === embarqueId ? -1 : b.id === embarqueId ? 1 : 0,
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-body flex items-center gap-2">
          <Link className="h-4 w-4" />
          Embarques del BL Master: {blMaster}
        </CardTitle>
        <p className="text-body-sm text-muted-foreground">
          {relacionados.length} contenedores · {formatNumber(totalPeso, { suffix: "kg" })} · {formatNumber(totalVol, { decimals: 2, suffix: "m³" })} · {formatNumber(totalPiezas)} piezas
        </p>
      </CardHeader>
      <CardContent className="p-0">
        <DataTable<RelacionadoRow>
          columns={defineColumns<RelacionadoRow>([
            { id: "expediente", header: "Expediente", meta: { className: "font-medium" }, cell: ({ row }) => {
              const r = row.original;
              return (
                <span className="inline-flex items-center gap-2">
                  {r.expediente}
                  {r.id === embarqueId && <Badge variant="outline" className="text-label px-1.5 py-0">Actual</Badge>}
                </span>
              );
            } },
            { id: "bl_house", header: "BL House", meta: { className: "text-body-sm" }, cell: ({ row }) => row.original.bl_house || '-' },
            { id: "contenedor", header: "Contenedor", meta: { className: "text-body-sm" }, cell: ({ row }) => {
              const r = row.original;
              return r.contenedor ? `${r.contenedor}${r.tipo_contenedor ? ` (${r.tipo_contenedor})` : ''}` : '-';
            } },
            { id: "peso", header: "Peso", meta: { className: "text-right text-body-sm tabular-nums", headerClassName: "text-right" },
              cell: ({ row }) => formatNumber(Number(row.original.peso_kg), { suffix: "kg" }) },
            { id: "volumen", header: "Volumen", meta: { className: "text-right text-body-sm tabular-nums", headerClassName: "text-right" },
              cell: ({ row }) => formatNumber(Number(row.original.volumen_m3), { decimals: 2, suffix: "m³" }) },
            { id: "piezas", header: "Piezas", meta: { className: "text-right text-body-sm tabular-nums", headerClassName: "text-right" },
              cell: ({ row }) => formatNumber(row.original.piezas) },
            { id: "estado", header: "Estado", cell: ({ row }) => (
              <StatusBadge domain="embarque" status={row.original.estado} />
            ) },
          ])}

          data={ordenados}
          rowKey={(r) => r.id}
          density={TABLE_DENSITY.embebida}
          rowClassName={(r) => r.id === embarqueId ? 'bg-accent/10 font-medium' : ''}
          getRowHref={(r) => r.id !== embarqueId ? `/embarques/${r.id}` : null}
          footer={
            <DataTableTotalsRow label="Totales:" labelSpan={3} values={[
              formatNumber(totalPeso, { suffix: "kg" }),
              formatNumber(totalVol, { decimals: 2, suffix: "m³" }),
              formatNumber(totalPiezas),
              "",
            ]} />
          }
        />
      </CardContent>
    </Card>
  );
}
