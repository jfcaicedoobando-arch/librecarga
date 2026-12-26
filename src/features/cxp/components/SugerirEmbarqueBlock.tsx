/**
 * Sub-bloque del Dialog "Capturar factura de proveedor": se muestra cuando NO
 * hay conceptos_costo pendientes para el proveedor. Permite:
 *   1. Ver embarques sugeridos automáticamente (RPC `sugerir_embarques_para_proveedor`).
 *   2. Buscar manualmente por expediente / BL / cliente.
 *   3. Seleccionar un embarque y crear un concepto_costo ad-hoc al guardar.
 *
 * El componente sólo NOTIFICA la selección al padre via `onSeleccionar`;
 * la creación del concepto se hace en `useNuevaFacturaProveedorForm` en el submit.
 */
import { useState } from "react";
import { Loader2, Sparkles, Check } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import SearchInput from "@/components/shared/SearchInput";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDebounce } from "@/hooks/shared";
import {
  useSugerirEmbarquesProveedor,
  useBuscarEmbarquesPorTexto,
  type EmbarqueSugerido,
} from "@/features/cxp/hooks";

import {
  esEstadoNoVinculable,
  MOTIVO_EMBARQUE_NO_VINCULABLE,
} from "@/features/cxp/services/sugerirEmbarques";
import type { EmbarqueSeleccionado } from "@/features/cxp/types";
import { formatFechaEs } from "@/lib/formatters";



interface Props {
  proveedorId: string;
  soloBusqueda?: boolean;
  proveedorNombre: string;
  organizationId: string | null;
  seleccionado: EmbarqueSeleccionado | null;
  onSeleccionar: (sel: EmbarqueSeleccionado | null) => void;
}

function resultadoEmbarques(
  term: string,
  soloBusqueda: boolean,
  sugerencias: ReturnType<typeof useSugerirEmbarquesProveedor>,
  busqueda: ReturnType<typeof useBuscarEmbarquesPorTexto>,
) {
  if (soloBusqueda && term.length < 2) return { lista: [], loading: false, mostrarVacio: false };
  const consulta = term.length >= 2 ? busqueda : sugerencias;
  const lista = consulta.data ?? [];
  return { lista, loading: consulta.isLoading, mostrarVacio: !consulta.isLoading && lista.length === 0 };
}

export function SugerirEmbarqueBlock({
  proveedorId, proveedorNombre, organizationId, seleccionado, onSeleccionar, soloBusqueda = false,
}: Props) {
  const [term, setTerm] = useState("");
  const debounced = useDebounce(term, 300);
  const sug = useSugerirEmbarquesProveedor(soloBusqueda ? null : proveedorId, organizationId);
  const search = useBuscarEmbarquesPorTexto(debounced, organizationId, term.length >= 2);

  const consulta = resultadoEmbarques(term, soloBusqueda, sug, search);
  const { lista, loading, mostrarVacio } = consulta;

  const handlePick = (e: EmbarqueSugerido) => {
    onSeleccionar({
      embarqueId: e.embarque_id,
      expediente: e.expediente ?? e.embarque_id.slice(0, 8),
      concepto: `Servicios ${proveedorNombre}`.slice(0, 200),
    });
  };

  if (seleccionado) {
    return (
      <Alert variant="success" className="px-4 py-3 [&>svg]:left-4 [&>svg]:top-3.5 [&>svg~*]:pl-6">
        <Check className="h-4 w-4" aria-hidden />
        <AlertDescription className="space-y-2">
          <div className="flex items-center gap-2 text-body">
            <span className="font-medium">Se creará un costo en el embarque</span>
            <Badge variant="outline" className="font-mono">{seleccionado.expediente}</Badge>
            <Button variant="ghost" size="sm" className="ml-auto h-7"
              onClick={() => onSeleccionar(null)}>
              Cambiar
            </Button>
          </div>
          <div className="space-y-1">
            <Label htmlFor="sugerir-embarque-concepto">Descripción del concepto a crear</Label>
            <Input
              id="sugerir-embarque-concepto"
              value={seleccionado.concepto}
              onChange={(e) => onSeleccionar({ ...seleccionado, concepto: e.target.value })}
              placeholder="Ej. Flete marítimo, Maniobras, Demoras…"
            />
            <p className="text-body-sm text-muted-foreground">
              Se registrará por el subtotal de la factura, sin impuestos, y quedará pendiente hasta registrar el pago.
            </p>
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="rounded-lg border bg-muted/20 px-4 py-3 space-y-3">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-accent" />
        <Label className="text-body font-semibold">
          {soloBusqueda ? "Vincular un embarque manualmente" : "Este proveedor no tiene costos pre-cargados"}
        </Label>
      </div>
      <p className="text-body-sm text-muted-foreground">
        Liga la factura a un embarque y crearemos el costo directo del embarque automáticamente.
      </p>

      <SearchInput
        value={term}
        onChange={setTerm}
        placeholder="Buscar por expediente, BL o cliente…"
        aria-label="Buscar embarque por expediente, BL o cliente"
        inputClassName="md:h-9"
      />

      {loading && (
        <div className="flex items-center gap-2 text-body-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Buscando embarques…
        </div>
      )}

      {mostrarVacio && (
        <p className="text-body-sm text-muted-foreground italic">
          {term.length >= 2
            ? "No encontramos expedientes con ese texto."
            : "No hay sugerencias automáticas. Busca por expediente, BL o cliente."}
        </p>
      )}

      {!loading && lista.length > 0 && (
        <div className="space-y-1.5 max-h-56 overflow-y-auto overscroll-contain">
          {term.length < 2 && (
            <p className="text-body-sm font-medium text-muted-foreground">
              Sugeridos para {proveedorNombre}:
            </p>
          )}
          {lista.map((e) => {
            const bloqueado = esEstadoNoVinculable(e.estado);
            const exp = e.expediente ?? e.embarque_id.slice(0, 8);
            return (
              <Button
                key={e.embarque_id}
                type="button"
                variant="ghost"
                disabled={bloqueado}
                aria-label={
                  bloqueado
                    ? `Expediente ${exp} no disponible: ${MOTIVO_EMBARQUE_NO_VINCULABLE}`
                    : `Vincular embarque ${exp}`
                }
                onClick={() => handlePick(e)}
                className="h-auto w-full flex-col items-stretch justify-start gap-0 whitespace-normal rounded-md border bg-background px-3 py-2 text-left font-normal hover:border-accent hover:bg-accent/5 transition-colors disabled:opacity-100 disabled:bg-muted/40"
              >
                <div className="flex items-center gap-2 text-body">
                  <span className="font-mono font-medium">{e.expediente ?? "—"}</span>
                  <span className="text-muted-foreground truncate">· {e.cliente_nombre ?? "Sin cliente"}</span>
                  {e.estado && (
                    <Badge
                      variant={bloqueado ? "outline" : "secondary"}
                      className="ml-auto text-body-sm"
                    >
                      {e.estado}
                    </Badge>
                  )}
                </div>
                <div className="text-body-sm text-muted-foreground mt-0.5 flex items-center gap-2">
                  {bloqueado ? (
                    <span className="text-warning">{MOTIVO_EMBARQUE_NO_VINCULABLE}</span>
                  ) : (
                    <>
                      <span className="text-accent">{e.match_tipo}</span>
                      {e.eta && <span>· ETA {formatFechaEs(e.eta)}</span>}
                    </>
                  )}
                </div>
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
