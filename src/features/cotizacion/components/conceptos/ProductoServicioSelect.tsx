/**
 * ProductoServicioSelect — Combobox estricto para elegir un producto/servicio
 * del catálogo maestro de la organización.
 *
 * Uso: dentro de cada renglón de concepto de cotización (USD/MXN). Al elegir
 * un producto, el caller recibe el objeto completo para autocompletar
 * descripción, tipo de IVA y tasa aplicada.
 *
 * Modo estricto: no permite texto libre. Si el catálogo está vacío o el valor
 * actual no existe en el catálogo (concepto legacy), se muestra con estilo
 * `warning` y el usuario debe elegir una opción válida.
 *
 * Q-10 (Ola 4): dos escapes al modo estricto, ambos opt-in vía props:
 *  - `onConceptoLibre`: permite capturar un texto sin clave SAT (marcado
 *    `concepto_libre` por el caller — usado en costos internos).
 *  - CTA "Crear concepto": alta rápida sin salir del wizard.
 */
import { useState } from "react";
import { ChevronsUpDown, AlertTriangle, PenLine, Plus, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useProductosCatalogo, type ProductoCatalogo } from "@/features/cotizacion/hooks/useProductosCatalogo";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import type { AppRole } from "@/types/appRole";
import { useIvaFronteraHabilitada } from "@/features/configuracion/hooks/useIvaFrontera";
import { ProductoServicioOptions } from "./ProductoServicioOptions";
import { quitarCodigoCargo } from "@/features/costeo/domain/catalogoCargos";

/**
 * R-04: roles puramente comerciales. El catálogo SAT es maestro contable, así
 * que ellos lo consultan pero no dan de alta claves nuevas desde el wizard
 * (los administradores sí conservan el CTA).
 */
const ROLES_SIN_ALTA_CATALOGO: readonly AppRole[] = ["vendedor", "ejecutivo_pricing", "gerente_comercial"];
import { CrearConceptoInlineForm } from "./CrearConceptoInlineForm";

interface Props {
  value: string; // nombre actual guardado en la cotización
  onSelect: (producto: ProductoCatalogo) => void;
  placeholder?: string;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  /** Q-10: si se provee, el combobox ofrece "usar como concepto libre" con el texto buscado. */
  onConceptoLibre?: (texto: string) => void;
}


/** Pie del combobox: concepto libre y alta rápida (extraído por complejidad). */
function PieAcciones({
  search, onConceptoLibre, puedeCrearConcepto, onCrear, onCerrar,
}: {
  search: string;
  onConceptoLibre?: (texto: string) => void;
  puedeCrearConcepto: boolean;
  onCrear: () => void;
  onCerrar: () => void;
}) {
  const texto = search.trim();
  return (
    <div className="shrink-0 border-t p-1 space-y-1">
      {onConceptoLibre && texto.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start text-body-sm"
          onClick={() => { onConceptoLibre(texto); onCerrar(); }}
        >
          <PenLine className="h-3.5 w-3.5 mr-1.5" /> Usar "{texto}" como concepto libre
        </Button>
      )}
      {puedeCrearConcepto && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start text-body-sm"
          onClick={onCrear}
        >
          <Plus className="h-3.5 w-3.5 mr-1.5" /> Crear concepto
        </Button>
      )}
    </div>
  );
}

function OpcionesCatalogo({ productos, seleccionadoId, fronteraHabilitada, puedeCrearConcepto, onSelect }: {
  productos: ProductoCatalogo[];
  seleccionadoId?: string;
  fronteraHabilitada: boolean;
  puedeCrearConcepto: boolean;
  onSelect: Props["onSelect"];
}) {
  if (productos.length === 0) {
    return (
      <EmptyStateInline
        icon={Package}
        message="No hay productos activos en el catálogo."
        hint={puedeCrearConcepto ? "Da de alta productos en Configuración → Facturación, o usa el botón de abajo." : undefined}
        density="compact"
      />
    );
  }
  return (
    <>
      <CommandEmpty className="p-0">
        <div className="p-3 text-body text-muted-foreground">Sin coincidencias.</div>
      </CommandEmpty>
      <ProductoServicioOptions productos={productos} seleccionadoId={seleccionadoId}
        fronteraHabilitada={fronteraHabilitada} onSelect={onSelect} />
    </>
  );
}

export function ProductoServicioSelect({ value, onSelect, placeholder = "Selecciona producto", disabled, onConceptoLibre, ...accesibilidad }: Props) {
  const { effectiveRole } = useAuth();
  const { organizationId } = useOrgActiva();
  const puedeCrearConcepto = effectiveRole != null && !ROLES_SIN_ALTA_CATALOGO.includes(effectiveRole);
  const { productos, isLoading, isError, isFetching, refetch, porNombre } = useProductosCatalogo(organizationId);
  const fronteraHabilitada = useIvaFronteraHabilitada();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creando, setCreando] = useState(false);

  const visible = quitarCodigoCargo(value);
  const seleccionado = value ? porNombre.get(value.toLowerCase()) ?? porNombre.get(visible.toLowerCase()) : undefined;
  const esLegacy = !!value && !seleccionado;

  const cerrarYResetear = () => {
    setOpen(false);
    setCreando(false);
    setSearch("");
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setCreando(false); setSearch(""); } }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          {...accesibilidad}
          disabled={disabled || isLoading}
            className={cn(
              "w-full min-w-0 justify-between overflow-hidden font-normal",
              // VIS-CE-251-02: `text-warning-foreground` era casi invisible en
              // tema oscuro sobre fondo normal; `text-warning` (ámbar) se lee
              // en claro y oscuro y mantiene la señal de "valor legacy".
              esLegacy && "border-warning text-warning",
              !value && "text-muted-foreground",
            )}
        >
          <span className="truncate flex items-center gap-1">
            {esLegacy && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />}
            {visible || placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="flex max-h-[var(--radix-popover-content-available-height)] w-[320px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden p-0" align="start" collisionPadding={8}>
        {isError ? (
          <ErrorStateInline title="No se pudo consultar el catálogo" message="Reintenta para consultar los productos disponibles."
            onRetry={() => void refetch()} retrying={isFetching} />
        ) : creando && organizationId ? (
          <CrearConceptoInlineForm
            organizationId={organizationId}
            nombreInicial={search}
            onCancel={() => setCreando(false)}
            onCreado={(p) => { onSelect(p); cerrarYResetear(); }}
          />
        ) : (
          <Command shouldFilter={productos.length > 0} className="min-h-0 flex-1">
            <CommandInput placeholder="Buscar producto…" value={search} onValueChange={setSearch} />
            <CommandList className="min-h-0 flex-1 overflow-y-auto">
              <OpcionesCatalogo productos={productos} seleccionadoId={seleccionado?.id}
                fronteraHabilitada={fronteraHabilitada} puedeCrearConcepto={puedeCrearConcepto}
                onSelect={(producto) => { onSelect(producto); cerrarYResetear(); }} />
            </CommandList>
            <PieAcciones
              search={search}
              onConceptoLibre={onConceptoLibre}
              puedeCrearConcepto={Boolean(organizationId) && puedeCrearConcepto}
              onCrear={() => setCreando(true)}
              onCerrar={cerrarYResetear}
            />
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}
