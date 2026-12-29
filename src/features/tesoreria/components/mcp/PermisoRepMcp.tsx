import { useState } from "react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AccesoMcp } from "../../services/mcp";

type Props = {
  acceso: AccesoMcp;
  empresa: string;
  habilitado: boolean;
  ocupado: boolean;
  actualizando: boolean;
  guardar: () => Promise<void>;
};

export function PermisoRepMcp({ acceso, empresa, habilitado, ocupado, actualizando, guardar }: Props) {
  const [abierto, abrir] = useState(false);
  const accion = habilitado ? "Quitar permiso de sustitución de REP" : "Habilitar sustitución de REP";
  const nombre = acceso.nombre + " · " + acceso.id.slice(0, 8);
  return (
    <>
      {habilitado && <Badge variant="warning">Sustitución de REP habilitada</Badge>}
      <Button variant="outline" className="h-auto min-h-11 whitespace-normal md:min-h-10" disabled={ocupado || actualizando} onClick={() => abrir(true)}
        aria-label={accion + " en " + nombre}>{accion}</Button>
      <ConfirmActionDialog open={abierto} onOpenChange={abrir} title={accion}
        description={<strong className="break-words">{nombre} · {empresa}</strong>}
        confirmLabel={habilitado ? "Quitar permiso" : "Habilitar solo esta conexión"}
        isPending={ocupado} confirmDisabled={actualizando} onConfirm={async () => { await guardar(); abrir(false); }}>
        {habilitado ? (
          <p>El asistente conservará la consulta y preparación de propuestas. Los comprobantes emitidos y las solicitudes ya enviadas siguen su curso.</p>
        ) : (
          <>
            <p>El asistente podrá sustituir complementos de pago con efectos fiscales. Autoriza cada paso por separado en tu cliente MCP.</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Revisa la propuesta y autoriza timbrar el REP sustituto.</li>
              <li>Verifica ambos folios fiscales y autoriza solicitar la cancelación del original.</li>
            </ol>
            <p>Este permiso no permite transferir dinero ni se conserva al renovar la conexión.</p>
            {acceso.modo === "oauth" && <p>En OAuth también debes autorizar el permiso <code>lc.rep</code>.</p>}
          </>
        )}
      </ConfirmActionDialog>
    </>
  );
}
