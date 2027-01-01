import { useState } from "react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AccesoMcp, TipoPermisoRep } from "../../services/mcp";

type Props = {
  tipo: TipoPermisoRep;
  acceso: AccesoMcp;
  empresa: string;
  habilitado: boolean;
  ocupado: boolean;
  actualizando: boolean;
  guardar: () => Promise<void>;
};

export function PermisoRepMcp({ tipo, acceso, empresa, habilitado, ocupado, actualizando, guardar }: Props) {
  const [abierto, abrir] = useState(false);
  const agrupado = tipo === "agrupado";
  const permiso = agrupado ? "REP agrupado" : "sustitución de REP";
  const accion = (habilitado ? "Quitar permiso de " : "Habilitar ") + permiso;
  const nombre = acceso.nombre + " · " + acceso.id.slice(0, 8);
  return (
    <>
      {habilitado && <Badge variant="warning">{agrupado ? "REP agrupado habilitado" : "Sustitución de REP habilitada"}</Badge>}
      <Button variant="outline" className="h-auto min-h-11 whitespace-normal md:min-h-10" disabled={ocupado || actualizando} onClick={() => abrir(true)}
        aria-label={accion + " en " + nombre}>{accion}</Button>
      <ConfirmActionDialog open={abierto} onOpenChange={abrir} title={accion}
        description={<strong className="break-words">{nombre} · {empresa}</strong>}
        confirmLabel={habilitado ? "Quitar permiso" : "Habilitar solo esta conexión"}
        isPending={ocupado} confirmDisabled={actualizando} onConfirm={async () => { await guardar(); abrir(false); }}>
        {agrupado && <p>El permiso de REP agrupado es independiente del permiso de sustitución.</p>}
        {habilitado ? (
          <p>El asistente conservará la consulta y preparación de propuestas. Los comprobantes emitidos y las solicitudes ya enviadas siguen su curso.</p>
        ) : agrupado ? (
          <>
            <p>El asistente podrá emitir un solo complemento de pago para varias facturas externas y aplicar un abono existente.</p>
            <p>Antes de autorizar el timbrado en tu cliente MCP, coteja la transferencia y el ordenante con el banco. Descarta pagos previos,
              sustituciones y notas de crédito adicionales en el SAT y el ERP anterior.</p>
            <p>Este permiso no permite transferir dinero ni se conserva al renovar la conexión.</p>
            {acceso.modo === "oauth" && <p>En OAuth autoriza <code>lc.read</code>, <code>lc.prepare</code> y <code>lc.rep</code>.</p>}
          </>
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
