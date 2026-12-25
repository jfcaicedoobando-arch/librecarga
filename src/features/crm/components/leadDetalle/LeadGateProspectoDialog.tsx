/**
 * Diálogo del gate Lead → Prospecto.
 *
 * v13.823.31 — Antes, si faltaban campos del perfil ICP, "Calificar como
 * prospecto" sólo emitía un toast (que podía quedar deduplicado y parecer que
 * "no pasaba nada"). Ahora el usuario recibe una lista accesible de faltantes y
 * un CTA que lo lleva al Perfil ICP.
 */
import { ClipboardList } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  faltantes: string[];
  /** Lleva el foco al Perfil ICP del lead. */
  onIrAlPerfil: () => void;
}

export default function LeadGateProspectoDialog({
  open, onOpenChange, faltantes, onIrAlPerfil,
}: Props) {
  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={ClipboardList}
      title="Falta completar el perfil comercial"
      description="Para calificar el lead como prospecto captura estos campos del Perfil ICP:"
      size="md"
      footer={(
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button>
          <Button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onIrAlPerfil();
            }}
          >
            Ir al Perfil ICP
          </Button>
        </>
      )}
    >
      <ul className="list-disc pl-5 space-y-1 text-body-sm" aria-label="Campos faltantes del perfil ICP">
        {faltantes.map((campo) => (
          <li key={campo}>{campo}</li>
        ))}
      </ul>
    </FormDialogShell>
  );
}
