/**
 * FacturaPagosTabla — tabla presentacional del historial de pagos.
 * Extraída de `FacturaPagosSection` para respetar el límite de 200 líneas.
 * Migrada a `DataTable` (Ola F, punto 8) con `TABLE_DENSITY.embebida`.
 * Migrada a `ResponsiveDataTable` para eliminar scroll horizontal en móvil.
 * v13.823.240 — Agrega acción "Cancelar REP" para pagos con complemento vigente.
 */
import { AccionesPagoFactura } from "./AccionesPagoFactura";
import { createContext, Suspense, useContext, useMemo } from "react";
import { useContenedorEstrecho } from "@/hooks/shared/useContenedorEstrecho";
import { CobroEnTesoreria } from "@/features/tesoreria";
import { Hint } from "@/components/shared/Hint";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { FORMAS_PAGO_SAT, labelDeCatalogo } from "@/constants/catalogosSAT";
import { PagoRepCell } from "./PagoRepCell";
import { FacturaPagosMobileCard } from "./FacturaPagosMobileCard";
import { esPagoAnulado } from "@/lib/financial/saldoFactura";
import { referenciasAbonos } from "../../domain/referenciasAbonos";

export interface PagoRow {
  id: string;
  factura_id?: string;
  organization_id?: string;
  cuenta_bancaria_id?: string | null;
  lote_id?: string | null;
  fecha_pago: string;
  monto: number | string;
  monto_aplicado_factura: number | string;
  moneda: string;
  forma_pago: string;
  referencia?: string | null;
  estado_rep?: string | null;
  serie_rep?: string | null;
  folio_rep?: number | string | null;
  uuid_rep?: string | null;
  facturapi_rep_id?: string | null;
  facturapi_rep_claim_at?: string | null;
  rep_cancelado_en?: string | null;
  rep_cancellation_status?: string | null;
  sustitucion?: "abierta" | "sin_verificar" | "sin_permiso";
}

interface Props {
  pagos: PagoRow[];
  facturaId: string;
  facturaNumero?: string;
  organizationId?: string | null;
  clienteNombre?: string;
  rfcCliente?: string | null;
  moneda: string;
  canEdit: boolean;
  soloLectura?: boolean;
  onSustituir?: (pago: PagoRow) => void;
  onEliminar: (pagoId: string) => void;
  onCancelarRep: (pago: PagoRow) => void;
  onPreviewRep: (id: string, label: string, uuidRep?: string) => void;
}

function importeClase(p: PagoRow) {
  return esPagoAnulado(p) ? "text-muted-foreground line-through" : "font-medium";
}

type Referencias = ReturnType<typeof referenciasAbonos>;
const ReferenciasContext = createContext<Referencias>([]);

function VinculoTesoreria(props: React.ComponentProps<typeof CobroEnTesoreria>) {
  const referencias = useContext(ReferenciasContext);
  return <CobroEnTesoreria {...props} referencias={referencias} />;
}

function detalleCobro(p: PagoRow, { organizationId, facturaNumero, soloLectura, facturaId }: Omit<Props, "pagos">) {
  if (!organizationId || !facturaNumero || soloLectura || esPagoAnulado(p)
    || p.organization_id !== organizationId || p.factura_id !== facturaId) return null;
  return <Suspense fallback={null}>
    <VinculoTesoreria org={organizationId} folio={facturaNumero} pago={p.id} factura={facturaId}
      cuenta={p.cuenta_bancaria_id} lote={p.lote_id} />
  </Suspense>;
}

function columnas(props: Omit<Props, "pagos">): ColumnDef<PagoRow, unknown>[] {
  const { facturaId, organizationId, clienteNombre, rfcCliente, moneda, canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep } = props;
  return defineColumns<PagoRow>([
    {
      id: "fecha", header: "Fecha y forma", meta: { width: COL_W.nombre },
      cell: ({ row }) => (
        <div className="space-y-1">
          <div className="font-medium tabular-nums">{formatDate(row.original.fecha_pago)}</div>
          <div className="max-w-52 text-body-sm text-muted-foreground">
            {labelDeCatalogo(FORMAS_PAGO_SAT, row.original.forma_pago)}
          </div>
          {esPagoAnulado(row.original) && <div className="text-label text-muted-foreground">Anulado</div>}
        </div>
      ),
    },
    {
      id: "referencia", header: "Referencia y cuenta", meta: { width: COL_W.texto },
      cell: ({ row }) => (
        <div className="max-w-xs">
          <Hint label={row.original.referencia ?? ""}>
            <span className="block truncate font-medium">{row.original.referencia || "—"}</span>
          </Hint>
          {detalleCobro(row.original, props)}
        </div>
      ),
    },
    {
      id: "monto", header: "Recibido", meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap" },
      cell: ({ row }) => (
        <span className={importeClase(row.original)}>
          {formatCurrency(Number(row.original.monto), row.original.moneda)}
        </span>
      ),
    },
    {
      id: "aplicado", header: "Aplicado", meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap" },
      cell: ({ row }) => (
        <span className={importeClase(row.original)}>
          {esPagoAnulado(row.original)
            ? formatCurrency(0, moneda)
            : formatCurrency(Number(row.original.monto_aplicado_factura), moneda)}
        </span>
      ),
    },
    {
      id: "rep", header: "REP", meta: { width: COL_W.texto, className: "pl-6", headerClassName: "pl-6" },
      cell: ({ row }) => {
        const p = row.original;
        return (
          <PagoRepCell
            pagoId={p.id} uuidRep={p.uuid_rep ?? undefined} facturaId={facturaId} organizationId={organizationId}
            clienteNombre={clienteNombre} rfcCliente={rfcCliente}
            monto={Number(p.monto)} moneda={p.moneda}
            estadoRep={p.estado_rep ?? null} serieRep={p.serie_rep ?? null}
            folioRep={p.folio_rep ?? null} cancellationStatus={p.rep_cancellation_status ?? null}
            facturapiRepId={p.facturapi_rep_id} facturapiRepClaimAt={p.facturapi_rep_claim_at}
            canEdit={canEdit} onPreview={onPreviewRep} soloLectura={soloLectura}
          />
        );
      },
    },

    ...(canEdit && !soloLectura
      ? [{
          id: "acciones", header: "", meta: { width: COL_W.acciones },
          cell: ({ row }: { row: { original: PagoRow } }) => (
            <AccionesPagoFactura pago={row.original} onEliminar={onEliminar} onCancelarRep={onCancelarRep}
              onSustituir={props.onSustituir} />
          ),
        }]
      : []),
  ]);
}

export function FacturaPagosTabla(props: Props) {
  const { pagos, facturaId, facturaNumero, organizationId, clienteNombre, rfcCliente, moneda,
    canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep, onSustituir } = props;
  const { medir, estrecho } = useContenedorEstrecho(928);
  const referencias = useMemo(() => referenciasAbonos(pagos, organizationId, facturaId), [pagos, organizationId, facturaId]);
  // Mantener estables las celdas preserva el foco y los menús al refrescar los datos.
  const columns = useMemo(() => columnas({
    facturaId, facturaNumero, organizationId, clienteNombre, rfcCliente, moneda,
    canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep, onSustituir,
  }), [facturaId, facturaNumero, organizationId, clienteNombre, rfcCliente, moneda,
    canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep, onSustituir]);

  return (
    <div ref={medir} className="lc-ledger min-w-0">
      <ReferenciasContext value={referencias}>
      <ResponsiveDataTable
        preferCards={estrecho}
        tableClassName="w-full"
        columns={columns}
        data={pagos}
        rowKey={(p) => p.id}
        density={TABLE_DENSITY.embebida}
        emptyMessage="Sin pagos registrados."
        mobileCard={(row) => (
          <FacturaPagosMobileCard
            row={row} detalleCobro={detalleCobro(row, props)} facturaId={facturaId} organizationId={organizationId}
            clienteNombre={clienteNombre} rfcCliente={rfcCliente}
            monedaFactura={moneda} canEdit={canEdit} soloLectura={soloLectura}
            onEliminar={onEliminar} onCancelarRep={onCancelarRep} onPreviewRep={onPreviewRep} onSustituir={onSustituir}
          />
        )}
      />
      </ReferenciasContext>
    </div>
  );
}
