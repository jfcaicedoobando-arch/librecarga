/** Botón "Aprobar como proveedor" para Contabilidad (proveedores provisionales). */
import { useState } from "react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Hint } from "@/components/shared/Hint";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAprobarProveedorProvisional } from "@/features/proveedor/hooks/useProveedoresProvisionales";

interface Props {
  proveedorId: string;
  nombre: string;
  disabled?: boolean;
  motivoDeshabilitado?: string;
}

export function AprobarProveedorButton({ proveedorId, nombre, disabled = false, motivoDeshabilitado }: Props) {
  const [abierto, setAbierto] = useState(false);
  const aprobar = useAprobarProveedorProvisional(proveedorId);
  const botonDeshabilitado = disabled || aprobar.isPending;
  const boton = (
    <Button size="sm" variant="default" className="min-h-11 md:min-h-9" disabled={botonDeshabilitado} onClick={() => setAbierto(true)}>
      <CheckCircle2 className="mr-2 size-4" /> Aprobar como proveedor
    </Button>
  );
  return (
    <>
      {disabled && motivoDeshabilitado ? (
        <Hint label={motivoDeshabilitado}>
          <span className="inline-flex" tabIndex={botonDeshabilitado ? 0 : undefined}>{boton}</span>
        </Hint>
      ) : boton}
      <ConfirmActionDialog
        open={abierto}
        onOpenChange={(open) => { if (!aprobar.isPending) setAbierto(open); }}
        title={`¿Aprobar a ${nombre}?`}
        description="Quita el bloqueo por alta provisional. Las facturas y los pagos conservan sus demás validaciones."
        confirmLabel="Confirmar aprobación"
        isPending={aprobar.isPending}
        onConfirm={() => aprobar.mutate(undefined, { onSuccess: () => setAbierto(false) })}
      />
    </>
  );
}
