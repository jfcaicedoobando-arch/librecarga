import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { formatFechaHora } from "@/lib/formatters";
import { cambiarLecturas, consultarLectores, type OpcionesLectura } from "../../services/mcpLecturas";
import type { SesionAccesoMcp } from "../../services/mcp";

const etiquetas: Record<string, string> = {
  lc_cuentas: "Cuentas enmascaradas",
  lc_excepciones_mes: "Excepciones de conciliación",
  lc_pendientes_facturacion: "Cobros y facturación pendientes",
  lc_mis_solicitudes: "Mis solicitudes y acuses",
  lc_cartera: "Cartera y flujo proyectado",
  lc_simular_remesa: "Simulación de remesas",
  lc_cotejo_contable: "Cotejo con LibrePaq",
  lc_alertas_embarques: "Alertas de embarques",
  lc_margen_embarque: "Margen real por embarque",
  lc_auditar_embarques: "Auditoría de embarques y diagnóstico de baja",
  lc_auditar_demoras: "Evidencia de demoras por contenedor",
  lc_buscar_duplicados_embarques: "Búsqueda de embarques duplicados",
  lc_revisar_documentos_embarque: "Comparación de documentos de embarque",
  lc_previsualizar_fusion: "Vista previa de fusión documental",
  lc_conciliar_embarque: "Conciliación bancaria por embarque",
  lc_auditar_fiscal_embarque: "Revisión fiscal por embarque con LibrePaq",
  lc_seguimiento_comercial: "Seguimiento comercial y Pricing",
};

type Props = { sesion: SesionAccesoMcp };

function Fila({ acceso, ocupado, guardar }: {
  acceso: OpcionesLectura;
  ocupado: boolean;
  guardar: (lecturas: string[]) => void;
}) {
  const [seleccion, seleccionar] = useState(acceso.lecturas);
  const modificado = seleccion.length !== acceso.lecturas.length || seleccion.some(n => !acceso.lecturas.includes(n));
  return (
    <fieldset disabled={ocupado} className="min-w-0 space-y-2 border-t py-3">
      <legend className="break-words pr-2 font-medium">{acceso.nombre} · {acceso.id.slice(0, 8)}</legend>
      <p className="text-body-sm text-muted-foreground">
        {acceso.rol.replaceAll("_", " ")} · {acceso.modo === "clave" ? "Clave manual" : "OAuth"} · Vence {formatFechaHora(acceso.vence)}
      </p>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {acceso.disponibles.map(n => (
          <label key={n} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-4" checked={seleccion.includes(n)}
              onChange={e => seleccionar(e.target.checked ? [...seleccion, n] : seleccion.filter(x => x !== n))} />
            {etiquetas[n] ?? n}
          </label>
        ))}
      </div>
      <Button disabled={!modificado || ocupado} onClick={() => guardar(seleccion)}>Guardar permisos de lectura</Button>
    </fieldset>
  );
}

export function LecturasMcp({ sesion }: Props) {
  const { role } = usePermissions();
  const [accesos, mostrar] = useState<OpcionesLectura[]>();
  const [ocupado, ocupar] = useState(false);
  const [aviso, avisar] = useState("");
  if (role !== "admin" && role !== "admin_org") return null;

  async function ejecutar(actual?: OpcionesLectura, lecturas: string[] = []) {
    const scope = captureAuthDataScope();
    ocupar(true);
    avisar("");
    try {
      scope.assertCurrent();
      if (actual) {
        const respuesta = await cambiarLecturas(sesion, actual, lecturas);
        scope.assertCurrent();
        mostrar(items => items?.map(item => item.id === actual.id ? respuesta : item));
        avisar("Permisos de lectura actualizados.");
      } else {
        const opciones = await consultarLectores(sesion);
        scope.assertCurrent();
        mostrar(opciones);
      }
    } catch {
      mostrar(undefined);
      avisar("No se pudieron confirmar los permisos. Actualiza las conexiones y revisa los cambios antes de guardar.");
    } finally {
      ocupar(false);
    }
  }

  return (
    <section aria-labelledby="lecturas-mcp" className="lc-section space-y-3">
      <SectionHeading id="lecturas-mcp" as="h2" variant="section">Consultas por conexión</SectionHeading>
      <p>Autoriza consultas de la empresa activa según el rol del titular. Estos permisos vencen con la conexión.</p>
      <Button variant="outline" disabled={ocupado} onClick={() => void ejecutar()}>
        {accesos ? "Actualizar permisos" : "Revisar permisos de lectura"}
      </Button>
      {aviso && <p role="status">{aviso}</p>}
      {accesos?.length === 0 && <p>No hay conexiones vigentes con consultas disponibles.</p>}
      {accesos?.map(acceso => (
        <Fila key={acceso.id + "/" + acceso.revisionLecturas} acceso={acceso} ocupado={ocupado}
          guardar={seleccion => void ejecutar(acceso, seleccion)} />
      ))}
    </section>
  );
}
