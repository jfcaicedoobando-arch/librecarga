import type { ConceptoVentaFacturacion as ConceptoVenta } from "@/features/embarques/types/embarque";
import { DataTable, defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatCurrency } from "@/lib/formatters";
import { ivaDeFila, etiquetaIvaFilas } from "@/features/embarques/domain/ivaConceptoVenta";
import { TratamientoIvaProforma } from "./TratamientoIvaProforma";
import type { Tables } from "@/types/db";
import type { TotalesProforma } from "./PasoSeleccionConceptos";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { TotalesFiscalesProforma } from "@/features/proformas";
import { leerFiscalProforma } from "@/features/proformas/domain";


interface Props {
  conceptosSeleccionados: ConceptoVenta[];
  totales: TotalesProforma;
  tasaIva: number;
  notas: string;
  pendientesIva: ConceptoVenta[];
  proformaCreada?: Tables<"proformas">;
}

export function PasoConfirmacionProforma({
  conceptosSeleccionados, totales, tasaIva, notas, pendientesIva, proformaCreada,
}: Props) {
  const bloquesFiscales = leerFiscalProforma(proformaCreada ?? {})?.bloques;
  const numeroCreado = proformaCreada?.numero;
  const antesDeRetenciones = !bloquesFiscales && conceptosSeleccionados.some((c) => c.evaluacion_fiscal != null);
  const etiquetaIvaMxn = etiquetaIvaFilas(
    conceptosSeleccionados.filter((c) => c.moneda === "MXN"),
    tasaIva,
  );
  return (
    <div className="space-y-4">
      {pendientesIva.length > 0 && (
        <div role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-body">
          Hay {pendientesIva.length} concepto(s) con IVA por confirmar. Vuelve y clasifícalos antes de generar la proforma.
        </div>
      )}
      <div className="rounded-md border bg-warning/10 border-warning/30 p-3 text-body">
        <p className="[color:hsl(var(--warning))]">
          {numeroCreado
            ? `Proforma ${numeroCreado} creada. Si la descarga falló, reintenta sólo su PDF; no se generará otra proforma.`
            : "Aún no se ha guardado nada. Revisa el resumen y confirma para generar la proforma y descargar el PDF."}
        </p>
      </div>

      <div className="border rounded-md overflow-hidden">
        <div className="bg-muted/50 px-3 py-2 border-b">
          <SectionHeading as="h3" count={conceptosSeleccionados.length}>Conceptos incluidos</SectionHeading>
        </div>
        <DataTable<ConceptoVenta>
          columns={defineColumns<ConceptoVenta>([
            { id: "desc", header: "Descripción", meta: { className: "font-medium" }, cell: ({ row }) => row.original.descripcion },
            { id: "cant", header: "Cant.", meta: { className: "text-right tabular-nums", headerClassName: "text-right" }, cell: ({ row }) => row.original.cantidad },
            { id: "pu", header: "P. Unit.", meta: { className: "text-right tabular-nums", headerClassName: "text-right" }, cell: ({ row }) => formatCurrency(Number(row.original.precio_unitario), row.original.moneda) },
            { id: "sub", header: "Subtotal", meta: { className: "text-right font-semibold tabular-nums", headerClassName: "text-right" },
              cell: ({ row }) => formatCurrency(Number(row.original.cantidad) * Number(row.original.precio_unitario), row.original.moneda) },
            { id: "moneda", header: "Moneda", cell: ({ row }) => row.original.moneda },
            { id: "iva", header: "Tratamiento IVA", meta: { className: "text-center", headerClassName: "text-center" },
              cell: ({ row }) => {
                const c = row.original;
                const aplica = ivaDeFila(c);
                return <TratamientoIvaProforma concepto={c} ivaActivo={aplica} />;
              } },
          ]) as ColumnDef<ConceptoVenta, unknown>[]}
          data={conceptosSeleccionados}
          rowKey={(c) => c.id}
          density={TABLE_DENSITY.embebida}
        />

      </div>



      {bloquesFiscales ? <div className="rounded-md border bg-muted/20 p-4">
        <TotalesFiscalesProforma bloques={bloquesFiscales} />
      </div> : <div className="rounded-md border-2 border-primary/30 bg-primary/5 p-4 space-y-2">
        <SectionHeading as="h3" className="mb-2">{antesDeRetenciones ? "Importes antes de retenciones" : "Totales finales"}</SectionHeading>
        {antesDeRetenciones && <p className="text-body-sm text-muted-foreground">El desglose fiscal y el neto se confirman al guardar la proforma.</p>}
        {totales.subtotal_usd > 0 && (
          <div className="space-y-1 text-body tabular-nums">
            <div className="flex justify-between"><span>Subtotal USD:</span><span>{formatCurrency(totales.subtotal_usd, "USD")}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>IVA USD:</span><span>{formatCurrency(totales.iva_usd, "USD")}</span></div>
            <div className="flex justify-between font-bold text-base pt-1 border-t"><span>Total USD:</span><span>{formatCurrency(totales.total_usd, "USD")}</span></div>
          </div>
        )}
        {totales.subtotal_mxn > 0 && (
          <div className={`space-y-1 text-body tabular-nums ${totales.subtotal_usd > 0 ? "mt-3 pt-3 border-t" : ""}`}>
            <div className="flex justify-between"><span>Subtotal MXN:</span><span>{formatCurrency(totales.subtotal_mxn, "MXN")}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>IVA ({etiquetaIvaMxn}) MXN:</span><span>{formatCurrency(totales.iva_mxn, "MXN")}</span></div>
            <div className="flex justify-between font-bold text-base pt-1 border-t"><span>Total MXN:</span><span>{formatCurrency(totales.total_mxn, "MXN")}</span></div>
          </div>
        )}
      </div>}

      {notas.trim() && (
        <div className="rounded-md border p-3 bg-muted/20">
          <p className="text-body-sm font-semibold text-muted-foreground mb-1">Notas:</p>
          <p className="text-body whitespace-pre-wrap">{notas}</p>
        </div>
      )}
    </div>
  );
}
