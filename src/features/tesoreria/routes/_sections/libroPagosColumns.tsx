/**
 * Columnas del libro maestro de pagos.
 * Muestra tipo, contraparte, documento, método, monto original y su
 * equivalente en pesos, más el estado de conciliación y del complemento.
 */
import { etiquetaMetodoPago } from "@/features/tesoreria/domain/metodoPago";
import { estadoPagoVisible } from "@/features/tesoreria/domain/conciliacionPago";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Hint } from "@/components/shared/Hint";
import { NotaPago } from "../../components/ConceptoCobro";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { FORMAS_PAGO_SAT, labelDeCatalogo } from "@/constants/catalogosSAT";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import {
  etiquetaTipoPagoLibro, esEntrada, estadoRepCanonico, tratamientoLibro,
  type PagoLibro,
} from "@/features/tesoreria/domain/libroPagos";

function EstadoRep({ pago }: { pago: PagoLibro }) {
  if (pago.tipo !== "cobro") return <span className="text-label text-muted-foreground">N/A</span>;
  return <StatusBadge domain="rep" status={estadoRepCanonico(pago.estado_rep)} />;
}

export function libroPagosColumns(): ColumnDef<PagoLibro, unknown>[] {
  return defineColumns<PagoLibro>([
    {
      id: "fecha",
      header: "Fecha",
      accessorFn: (p) => p.fecha,
      meta: { width: "w-28" },
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-body-sm tabular-nums">{formatDate(row.original.fecha)}</span>
      ),
    },
    {
      id: "tipo",
      header: "Tipo",
      accessorFn: etiquetaTipoPagoLibro,
      meta: { width: "w-28" },
      cell: ({ row }) => (
        row.original.es_ajuste
          ? <Badge variant="outline">{etiquetaTipoPagoLibro(row.original)}</Badge>
          : <StatusBadge domain="pago_tipo" status={row.original.tipo} />
      ),
    },
    {
      id: "contraparte",
      header: "Cliente / Proveedor",
      accessorFn: (p) => p.contraparte ?? "",
      cell: ({ row }) => (
        <div className="max-w-[240px]">
          <Hint label={row.original.contraparte ?? ""}>
            <span className="block truncate">{row.original.contraparte ?? "—"}</span>
          </Hint>
          {row.original.notas ? (
            <span className="line-clamp-2 break-words text-label text-muted-foreground">
              <NotaPago notas={row.original.notas} compacto />
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "documento",
      header: "Documento",
      accessorFn: (p) => p.documento_folio ?? "",
      cell: ({ row }) => {
        const folio = row.original.documento_folio ?? (row.original.tipo === "anticipo" ? "Sin factura" : "—");
        // MNY-P2.1: el cobro en lote (un depósito que cubrió varias facturas)
        // también debe verse como lote; antes sólo se marcaba el pago CxP.
        const enLote =
          (row.original.tipo === "pago" || row.original.tipo === "cobro") && !!row.original.lote_id;
        const etiquetaLote =
          row.original.tipo === "cobro" ? "Parte de un cobro en lote" : "Parte de un pago en lote";
        return (
          <div className="space-y-0.5">
            <span className={`block text-body-sm font-medium${row.original.documento_folio ? " font-mono" : ""}`}>{folio}</span>
            <span className="block text-label text-muted-foreground">{tratamientoLibro(row.original)}</span>
            {row.original.folio_rep && <span className="block text-label font-mono">{row.original.folio_rep}</span>}
            {enLote ? (
              <span className="block text-label text-muted-foreground">{etiquetaLote}</span>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "metodo",
      header: "Método / Ref.",
      accessorFn: (p) => p.metodo_pago ?? "",
      cell: ({ row }) => (
        <div className="max-w-[160px]">
          <Hint label={labelDeCatalogo(FORMAS_PAGO_SAT, row.original.metodo_pago, row.original.metodo_pago ?? undefined)}>
            <span className="block truncate text-body-sm">
              {etiquetaMetodoPago(row.original.metodo_pago)}
            </span>
          </Hint>
          {row.original.referencia ? (
            <span className="block truncate text-label text-muted-foreground">
              Ref. <span className="font-mono">{row.original.referencia}</span>
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "cuenta",
      header: "Cuenta",
      accessorFn: (p) => p.cuenta_alias ?? "",
      cell: ({ row }) => (
        <Hint label={row.original.cuenta_alias ?? ""}>
          <span className="block max-w-[140px] truncate text-body-sm">
            {row.original.cuenta_alias ?? "—"}
          </span>
        </Hint>
      ),
    },
    {
      id: "monto",
      header: "Monto",
      accessorFn: (p) => p.monto,
      // VT-28: min-width + nowrap para que "MXN" y la cifra no envuelvan en 2 líneas.
      meta: { align: "right", width: "w-32 min-w-[8rem]" },
      cell: ({ row }) => (
        <span
          className={`whitespace-nowrap tabular-nums ${tratamientoLibro(row.original) !== "Vigente" ? "text-foreground" : esEntrada(row.original) ? "text-success" : "text-destructive"}`}
        >
          {formatCurrency(row.original.monto, row.original.moneda)}
        </span>
      ),
    },
    {
      id: "monto_mxn",
      header: "Equiv. MXN",
      accessorFn: (p) => p.monto_mxn ?? 0,
      meta: { align: "right" },
      // MNY-P2.3: sin T/C registrado no se muestra un equivalente inventado.
      cell: ({ row }) => (
        <span className="tabular-nums text-body-sm text-muted-foreground">
          {row.original.monto_mxn == null
            ? "Sin T/C"
            : formatCurrency(row.original.monto_mxn, "MXN")}
        </span>
      ),
    },
    {
      id: "conciliado",
      header: "Conciliación",
      accessorFn: (p) => estadoPagoVisible(p),
      meta: { width: "w-32" },
      cell: ({ row }) =>
        (
          <StatusBadge
            domain="conciliacion"
            status={estadoPagoVisible(row.original)}
          />
        ),
    },
    {
      id: "rep",
      header: "Complemento",
      accessorFn: (p) => p.estado_rep ?? "",
      meta: { width: "w-28" },
      cell: ({ row }) => <EstadoRep pago={row.original} />,
    },
  ]);
}
