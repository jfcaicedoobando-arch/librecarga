import { useRef, useState } from "react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/shared/usePermissions";
import type { AccesoMcp } from "../../services/mcp";
import { operacionesMcp, type OperacionMcp, type OpcionesOperaciones } from "../../services/operacionesMcp";

const etiquetas = {
  capturar_nacional: "Capturar compras nacionales sin CFDI sobre costos libres",
  aprobar_inicial: "Aprobar por primera vez capturas nacionales sin CFDI",
  aplicar_remanente: "Aplicar remanentes de anticipos conciliados a compras aprobadas",
  vincular: "Vincular costos del mismo embarque a compras pagadas",
  reaprobar: "Volver a aprobar compras pagadas con vínculo corregido",
  cerrar: "Cerrar embarques y dejar definitivas sus comisiones",
  atribuir_nc: "Revisar y vincular conceptos de notas de crédito timbradas a sus facturas de venta",
};
type Props = { acceso: AccesoMcp; empresa: string; ocupado: boolean };

function puedeConfigurar(acceso: AccesoMcp, role: string | null | undefined) {
  return acceso.preparar && !acceso.modular && !!role && ["admin", "admin_org", "contador"].includes(role);
}

export function PermisosOperacionesMcp({ acceso, empresa, ocupado }: Props) {
  const { role } = usePermissions();
  const [actual, mostrar] = useState<OpcionesOperaciones>();
  const [seleccion, elegir] = useState<OperacionMcp[]>([]);
  const [confirmado, confirmar] = useState(false);
  const [aviso, informar] = useState("");
  const [esperando, esperar] = useState(false);
  const enCurso = useRef(false);
  if (!puedeConfigurar(acceso, role)) return null;

  async function consultar(guardar: boolean) {
    if (enCurso.current || ocupado) return;
    enCurso.current = true;
    esperar(true);
    informar("");
    try {
      const opciones = await operacionesMcp(acceso.id, guardar && actual ? { actual, elegidos: seleccion } : undefined);
      if (!guardar && opciones.disponibles.length) {
        confirmar(false);
        mostrar(opciones);
        elegir(opciones.permisos);
      } else {
        mostrar(undefined);
        informar(guardar ? "Permisos guardados. Actualiza las herramientas en tu cliente MCP." : "Sin permisos disponibles.");
      }
    } catch {
      mostrar(undefined);
      informar("No se pudo comprobar el acceso. Consulta los permisos antes de volver a guardar.");
    } finally {
      enCurso.current = false;
      esperar(false);
    }
  }

  const nombre = acceso.nombre + " · " + acceso.id.slice(0, 8);
  const concede = actual && seleccion.some(p => !actual.permisos.includes(p));
  const sinCambios = actual && actual.permisos.length === seleccion.length && seleccion.every(p => actual.permisos.includes(p));
  return (
    <>
      <Button variant="outline" disabled={ocupado || esperando} aria-label={"Permisos de embarques en " + nombre}
        onClick={() => void consultar(false)}>Permisos de embarques</Button>
      {aviso && <p className="basis-full text-body-sm" role="status">{aviso}</p>}
      {actual && (
        <ConfirmActionDialog open onOpenChange={v => { if (!v && !esperando) mostrar(undefined); }}
          title="Permisos de embarques" description={<strong className="break-words">{nombre} · {empresa}</strong>}
          confirmLabel="Guardar en esta conexión" confirmDisabled={ocupado || sinCambios || (concede && !confirmado)}
          isPending={esperando} onConfirm={() => consultar(true)}>
          <p>Activa únicamente las acciones que quieras autorizar desde el asistente. Usa un cliente que te pida confirmación antes de cada decisión.</p>
          <fieldset disabled={esperando || ocupado}>
            <legend className="font-medium">Acciones permitidas</legend>
            {actual.disponibles.map(p => (
              <label key={p} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-4 shrink-0" checked={seleccion.includes(p)}
                  onChange={e => elegir(e.target.checked ? [...seleccion, p] : seleccion.filter(v => v !== p))} />
                {etiquetas[p]}
              </label>
            ))}
          </fieldset>
          {concede && (
            <label className="flex min-h-11 items-center gap-2 font-medium">
              <input type="checkbox" className="size-4 shrink-0" checked={confirmado} disabled={esperando}
                onChange={e => confirmar(e.target.checked)} />
              Confirmo que mi cliente MCP solicita mi autorización para cada acción.
            </label>
          )}
          <p>El cierre bloquea la edición. Al renovar la conexión se desactivan estos permisos. Puedes retirarlos desmarcando las opciones y guardando.</p>
          {acceso.modo === "oauth" && <p>Para OAuth se requiere el alcance <code>lc.operaciones</code>.</p>}
        </ConfirmActionDialog>
      )}
    </>
  );
}
