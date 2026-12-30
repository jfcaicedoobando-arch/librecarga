import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { mensajeAg19, type PropuestaAg19 } from "@/services/ag19";
import { centavos, type Apunte } from "../../domain/evidencia";
import { coincidenciasAbono, tieneRelaciones } from "../../domain/identificarApunte";
import { useCobroAg19 } from "../../hooks/useCobroAg19";
import { CompararCobro, ConfirmarCobro } from "./ConfirmarCobro";
import { PrepararCobro } from "./PrepararCobro";
import type { OrigenCobro } from "./CobroAg19";

type Props = OrigenCobro & { solicitud: string; activo: boolean; apunte?: Apunte; salir: () => void };
type Control = ReturnType<typeof useCobroAg19>;

function coherente(p: PropuestaAg19, { datos, linea }: Props) {
  const lista = coincidenciasAbono(linea, datos.movimientos);
  const m = lista[0];
  if (lista.length > 1 || p.movimiento !== (m?.id ?? null) || (m && (m.fecha !== linea.fecha || tieneRelaciones(m)))) return false;
  if (p.modo === "ignorado") return m?.estadoConciliacion === "Ignorado" && p.efecto === 0;
  if (m && m.estadoConciliacion !== "Pendiente") return false;
  return p.efecto === (m ? 0 : p.importe) && !!p.cliente &&
    p.facturas.reduce((s, f) => s + centavos(f.total), 0) === centavos(p.importe);
}

function Acuse({ p, control }: { p: PropuestaAg19; control: Control }) {
  return <>
    <p className="font-medium" role="status">Abono documentado · {p.facturas.length || 1} {p.facturas.length > 1 ? "facturas" : "vínculo"}</p>
    <details className="space-y-2">
      <summary className="cursor-pointer py-2">Ver aplicaciones y aviso</summary>
      <CompararCobro p={p} />
      <p>Movimiento · {p.acuse?.movimiento}</p>
      <p>Aplicación bancaria · {p.acuse?.aplicacion}</p>
      <Button type="button" variant="outline" onClick={() => void control.descargar(p.id)}>Descargar aviso</Button>
    </details>
  </>;
}

function Decision({ props, control, p }: { props: Props; control: Control; p: PropuestaAg19 }) {
  if (p.acuse) return <Acuse p={p} control={control} />;
  const invalida = !props.editable || (!p.bloqueo && !coherente(p, props));
  return <>
    <CompararCobro p={p} />
    {invalida ? <p role="alert">La línea o el apunte cambiaron. Revisa el periodo y los vínculos antes de continuar.</p> :
      <ConfirmarCobro key={p.revision} propuesta={p} confirmar={control.confirmar} editar={props.editar} />}
  </>;
}

function Contenido({ props, control }: { props: Props; control: Control }) {
  const { consulta, propuesta, historial } = control;
  if (consulta.isError && !propuesta?.acuse) return <>
    <p role="alert">{mensajeAg19(consulta.error)}</p>
    <Button type="button" variant="outline" onClick={() => void consulta.refetch()}>Volver a consultar</Button>
  </>;
  if (consulta.isLoading) return <p role="status">Consultando el expediente del abono…</p>;
  if (historial) return <>{consulta.data?.map(p => <Acuse key={p.id} p={p} control={control} />)}</>;
  if (propuesta) return <Decision props={props} control={control} p={propuesta} />;
  if (!props.editable || props.solicitud) return <p role="alert">El depósito ya no admite esta operación.</p>;
  return <PrepararCobro {...props} preparar={control.preparar} />;
}

export default function EditorAg19(props: Props) {
  const { cuenta, linea, activo, solicitud, salir } = props;
  const control = useCobroAg19(props);
  const panel = useRef<HTMLFieldSetElement>(null);
  const ocupado = control.ocupado || control.consulta.isFetching || props.ocupado;
  const id = control.propuesta?.id;
  useLayoutEffect(() => {
    if (activo) {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [activo, id]);
  if (control.historial && !control.consulta.isError && !control.propuesta) return null;
  const ignorado = control.propuesta?.modo === "ignorado" || props.apunte?.estadoConciliacion === "Ignorado";
  const origen = new URLSearchParams({ cuenta, linea: linea.id, mes: linea.fecha.slice(0, 7) });
  return (
    <fieldset data-cobro-erp="" ref={panel} tabIndex={-1} className="lc-section min-w-0 space-y-3 [overflow-wrap:anywhere]"
      disabled={ocupado} aria-busy={ocupado}>
      <legend className="font-medium">{ignorado ? "Revisar apunte ignorado" : "Cobro del ERP anterior"}</legend>
      <Contenido props={props} control={control} />
      {control.aviso && <p className="text-destructive" role="alert">{control.aviso}</p>}
      {solicitud && !ocupado && <Link className="block py-2 text-primary underline" to={"?" + origen}>
        Volver a la línea bancaria
      </Link>}
      {!solicitud && activo && <Button type="button" variant="ghost" onClick={salir}>Volver a la línea bancaria</Button>}
    </fieldset>
  );
}
