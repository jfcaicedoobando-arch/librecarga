/**
 * Encabezado del detalle de proveedor (título, badges y acciones).
 * Vive aparte para respetar el límite de 200 líneas de la ruta.
 */
import { Truck, Pencil, Trash2, MoreHorizontal, AlertTriangle } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DetailHeader } from "@/components/shared/DetailHeader";
import type { Tables } from "@/types/db";
import { ProveedorCsfUpdateButton } from "./ProveedorCsfUpdateButton";
import { AprobarProveedorButton } from "./AprobarProveedorButton";
import { useAuth } from "@/lib/contexts/AuthContext";
import { datosFaltantesAprobacionProveedor, puedeAprobarProveedor } from "@/features/proveedor/services/altaProvisional";

interface Props {
  proveedor: Tables<"proveedores">;
  nombreFmt: string;
  rfcFmt: string;
  esNacional: boolean;
  categoriaLabel: string;
  volver: string | number | null | (() => void);
  canEdit: boolean;
  isAdmin: boolean;
  isDeleting: boolean;
  onEditar: () => void;
  onEliminar: () => void;
  onUpdate: (id: string, patch: Record<string, string>) => Promise<unknown>;
}

export function ProveedorDetalleHeader({
  proveedor, nombreFmt, rfcFmt, esNacional, categoriaLabel, volver,
  canEdit, isAdmin, isDeleting, onEditar, onEliminar, onUpdate,
}: Props) {
  const { effectiveRole } = useAuth();
  const provisional = proveedor.estado_alta === "provisional";
  const puedeAprobar = provisional && puedeAprobarProveedor(effectiveRole);
  const faltantes = provisional ? datosFaltantesAprobacionProveedor(proveedor) : [];
  const motivoFaltantes = faltantes.length > 0
    ? `Completa en Editar antes de aprobar: ${faltantes.join(", ")}.`
    : undefined;
  return (
    <DetailHeader
      backTo={volver}
      backLabel="Volver a Proveedores"
      icon={<Truck className="h-6 w-6 text-accent shrink-0" />}
      title={nombreFmt}
      subtitle={rfcFmt ? <span className="font-mono">{`RFC / Tax ID · ${rfcFmt}`}</span> : undefined}
      badge={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{categoriaLabel}</Badge>
          <Badge variant="outline" className="font-normal">
            {esNacional ? "Nacional" : "Extranjero"}
          </Badge>
          {provisional && <Badge variant="warning">Provisional · pendiente de Contabilidad</Badge>}
        </div>
      }
      meta={provisional ? (
        <Alert variant="warning" className="w-full">
          <AlertTriangle className="size-4" />
          <AlertTitle>Alta provisional: faltan validaciones para facturar o pagar</AlertTitle>
          <AlertDescription className="space-y-1 text-body-sm">
            <p>Puede usarse para capturar tarifas. Mientras siga provisional, no se podrán registrar sus facturas ni pagos.</p>
            <p>Antes de aprobar, Contabilidad debe completar en Editar: RFC / Tax ID, contacto, correo y al menos uno de estos datos bancarios: CLABE, SWIFT o IBAN.</p>
            <p>Aprobar retira sólo el bloqueo por alta provisional; las facturas y los pagos conservan sus demás validaciones.</p>
          </AlertDescription>
        </Alert>
      ) : undefined}
      trailing={canEdit ? (
        <>
          {puedeAprobar && (
            <AprobarProveedorButton
              proveedorId={proveedor.id}
              nombre={nombreFmt}
              disabled={faltantes.length > 0}
              motivoDeshabilitado={motivoFaltantes}
            />
          )}
          <Button size="sm" variant={puedeAprobar ? "outline" : "default"} className="min-h-11 md:min-h-9" onClick={onEditar}>
            <Pencil className="mr-2 h-4 w-4" /> Editar
          </Button>
          {esNacional && (
            <ProveedorCsfUpdateButton proveedor={proveedor} onUpdate={onUpdate} />
          )}
          {isAdmin && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Más acciones del proveedor ${nombreFmt}`}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={onEliminar}
                  disabled={isDeleting}
                  className="text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <Trash2 className="mr-2 h-4 w-4" /> Eliminar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      ) : undefined}
    />
  );
}
