/**
 * R-10 — Alta rápida de naviera desde el formulario de tarifas de costeo.
 * Antes había que salir a Configuración → Catálogos, perdiendo la captura.
 * El catálogo de navieras es global: sólo super_admin puede darlo de alta
 * (RLS "Super admin CRUD navieras"). Para otros roles no se muestra el botón.
 */
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { useAdminNavieras } from "@/features/catalogos/hooks";
import { usePermissions } from "@/hooks/shared";

interface Props {
  /** Se invoca con el id de la naviera recién creada para seleccionarla. */
  onCreada: (id: string) => void;
  /** `inline` = enlace discreto dentro de un formulario; `boton` = CTA de página. */
  variante?: "inline" | "boton";
  /** Texto del disparador. */
  etiqueta?: string;
}

export function NavieraQuickCreate({ onCreada, variante = "inline", etiqueta }: Props) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const { agregarNaviera } = useAdminNavieras();

  const { isSuperAdmin } = usePermissions();

  const puedeGuardar = code.trim().length > 0 && name.trim().length > 0;

  const handleGuardar = () => {
    if (!puedeGuardar) return;
    agregarNaviera.mutate(
      { code: code.trim().toUpperCase(), name: name.trim() },
      {
        onSuccess: (creada) => {
          const id = (creada as { id?: string } | null | undefined)?.id; // SAFE-CAST: la fábrica tipa `unknown`; insertNaviera devuelve { id }.
          if (id) onCreada(id);
          setCode("");
          setName("");
          setOpen(false);
        },
      },
    );
  };

  if (!isSuperAdmin) return null;

  return (
    <>
      {variante === "boton" ? (
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          <Plus className="mr-1 h-4 w-4" /> {etiqueta ?? "Nueva naviera"}
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 min-h-11 md:h-7 md:min-h-0 px-1 text-label text-muted-foreground"
          onClick={() => setOpen(true)}
        >
          <Plus className="mr-1 h-3 w-3" /> {etiqueta ?? "Agregar naviera"}
        </Button>
      )}

      <FormDialogShell
        open={open}
        onOpenChange={(next) => { if (!agregarNaviera.isPending) setOpen(next); }}
        busy={agregarNaviera.isPending}
        isDirty={code.trim().length > 0 || name.trim().length > 0}
        icon={Plus}
        title="Nueva naviera"
        description="Se agrega al catálogo de la organización y queda seleccionada en la tarifa."
        size="sm"
        footer={
          <>
            <FormDialogCancelarBoton onCancelar={() => setOpen(false)} disabled={agregarNaviera.isPending} />
            <Button type="button" onClick={handleGuardar} disabled={!puedeGuardar || agregarNaviera.isPending} loading={agregarNaviera.isPending}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label htmlFor="quick-naviera-code">Código (SCAC) *</Label>
            <Input
              id="quick-naviera-code"
              value={code}
              disabled={agregarNaviera.isPending}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Ej. MSCU"
              maxLength={10}
            />
          </div>
          <div>
            <Label htmlFor="quick-naviera-name">Nombre *</Label>
            <Input
              id="quick-naviera-name"
              value={name}
              disabled={agregarNaviera.isPending}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Mediterranean Shipping Company"
            />
          </div>
        </div>
      </FormDialogShell>
    </>
  );
}
