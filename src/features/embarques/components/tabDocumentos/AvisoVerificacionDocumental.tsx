import { Button } from "@/components/ui/button";
import type { VerificacionDocumentalPendiente } from "../../hooks/useDocsFaltantesParaEstado";

export function AvisoVerificacionDocumental({ estado }: { estado?: VerificacionDocumentalPendiente }) {
  if (!estado || estado.estado === "sin_permiso") return null;
  if (estado.estado === "consultando") {
    return <p role="status" className="text-body-sm text-muted-foreground">Verificando los requisitos documentales…</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-body-sm">No se pudieron verificar los requisitos documentales.</p>
      <Button type="button" variant="outline" size="sm" onClick={estado.reintentar}>Reintentar verificación</Button>
    </div>
  );
}
