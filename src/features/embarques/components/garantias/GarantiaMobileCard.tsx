import { ShieldCheck, ShieldOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { resolveTipoContenedorNombre, type TipoContenedorCatalogo } from "@/lib/domain/tipoContenedor";
import { ESTADO_GARANTIA_LABEL, type EstadoGarantia } from "@/features/embarques/types/garantia";
import { GarantiaEditableInput } from "./GarantiaEditableInput";
import { VenceBadge } from "./VenceBadge";
import type { GarantiaRow } from "@/features/embarques/hooks/useGarantiasColumns";

const ESTADOS: EstadoGarantia[] = ["pendiente", "depositado", "liberado", "retenido"];

interface Props {
  row: GarantiaRow;
  canEdit: boolean;
  tiposContenedor: TipoContenedorCatalogo[];
  onChangeEstado: (id: string, estado: EstadoGarantia) => void;
  onUpdateMonto: (id: string, monto: number) => void;
  onUpdateReferencia: (id: string, ref: string | null) => void;
}

export function GarantiaMobileCard({
  row, canEdit, tiposContenedor, onChangeEstado, onUpdateMonto, onUpdateReferencia,
}: Props) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono font-medium text-body">{row.numero_contenedor}</p>
          <p className="text-body-sm text-muted-foreground">
            {resolveTipoContenedorNombre(row.tipo_contenedor, tiposContenedor)}
          </p>
        </div>
        {row.tiene_carta_garantia ? (
          <Badge className="bg-success/15 text-success border-success/30"><ShieldCheck className="size-3.5 mr-1" />Carta</Badge>
        ) : (
          <Badge variant="outline" className="text-muted-foreground"><ShieldOff className="size-3.5 mr-1" />Sin carta</Badge>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`garantia-deposito-${row.id}`} className="text-label text-muted-foreground">Depósito USD</Label>
          {canEdit && !row.tiene_carta_garantia ? (
            <GarantiaEditableInput
              id={`garantia-deposito-${row.id}`}
              aria-label="Monto de depósito en USD"
              type="number"
              min={0}
              step="0.01"
              value={String(row.monto_deposito_usd ?? 0)}
              className="h-10 w-full text-right tabular-nums"
              onCommit={(value) => {
                const monto = Number(value);
                if (!Number.isFinite(monto) || monto < 0) return false;
                onUpdateMonto(row.id, monto);
                return true;
              }}
            />
          ) : (
            <p className="font-medium tabular-nums text-body">{formatCurrency(Number(row.monto_deposito_usd), "USD")}</p>
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor={`garantia-estado-${row.id}`} className="text-label text-muted-foreground">Estado</Label>
          {canEdit ? (
            <Select value={row.estado} onValueChange={(v) => onChangeEstado(row.id, v as EstadoGarantia)}>
              <SelectTrigger id={`garantia-estado-${row.id}`} className="h-10 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ESTADOS.map((e) => <SelectItem key={e} value={e}>{ESTADO_GARANTIA_LABEL[e]}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : (
            <div><StatusBadge domain="garantia_naviera" status={ESTADO_GARANTIA_LABEL[row.estado]} /></div>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`garantia-ref-${row.id}`} className="text-label text-muted-foreground">Referencia / Folio</Label>
        {canEdit && !row.tiene_carta_garantia ? (
          <GarantiaEditableInput
            id={`garantia-ref-${row.id}`}
            aria-label="Referencia o folio del depósito"
            type="text"
            value={row.referencia_deposito ?? ""}
            placeholder="Banco / folio"
            className="h-10 w-full"
            onCommit={(value) => {
              onUpdateReferencia(row.id, value.trim() || null);
              return true;
            }}
          />
        ) : (
          <p className="text-body-sm">{row.referencia_deposito || "—"}</p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-label text-muted-foreground">
        <span>Depósito: {row.fecha_deposito ? formatDate(row.fecha_deposito) : "—"}</span>
        <span>Liberación: {row.fecha_liberacion ? formatDate(row.fecha_liberacion) : "—"}</span>
        {row.estado === "liberado" ? <span>Liberado</span> : <VenceBadge fechaLimite={row.fecha_limite_devolucion} />}
      </div>
    </div>
  );
}
