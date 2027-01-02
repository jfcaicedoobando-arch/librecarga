import { useLayoutEffect, type ReactNode } from "react";
import { Link, useInRouterContext, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import type { ParFx, SeleccionFx } from "../domain/traspasoHistorico";
import { useTraspasoHistorico } from "../hooks/useTraspasoHistorico";
import { avisoFx, puedeRevisarTraspaso } from "../services/traspasoHistorico";
import { DecisionTraspasoHistorico, RegistroTraspasoHistorico } from "./DecisionTraspasoHistorico";
import { ResumenTraspasoHistorico } from "./ResumenTraspasoHistorico";

interface Props extends SeleccionFx {
  soporte?: ReactNode;
  descarga?: ReactNode;
  volverAMovimientos?: () => void;
  alRevisarTraspaso?: (activo: boolean) => void;
  cerrado?: boolean;
  ocupado?: boolean;
  editar?: (sucia: boolean) => void;
  children?: (divisas: boolean) => ReactNode;
}

function Barra({ descarga, volverAMovimientos }: Props) {
  if (!descarga && !volverAMovimientos) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {descarga}
      <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={volverAMovimientos}>
        Cerrar detalle<span className="lc-back"> · Volver a movimientos</span>
      </Button>
    </div>
  );
}

function revision(props: Props, divisas = false) {
  return <><Barra {...props} />{props.soporte}{props.children?.(divisas)}</>;
}

export function TraspasoHistorico(props: Props) {
  const router = useInRouterContext();
  const { linea, moneda } = props;
  if (!router || !linea.statementId || !linea.version || !["USD", "MXN"].includes(moneda)) return revision(props);
  return <Acceso {...props} />;
}

function Acceso(props: Props) {
  const [params] = useSearchParams();
  const { organizationId, userId, role, generation } = captureAuthDataScope();
  const { cuenta, linea: l } = props;
  if (!organizationId || !userId || !puedeRevisarTraspaso(role)) return revision(props);
  const solicitud = params.get("linea") === l.id ? params.get("fx") ?? "" : "";
  if (!solicitud && l.revision?.naturaleza !== "Traspaso" &&
      !/^(?:E(?:62|57) TRASPASO ENTRE CUENTAS$|TRASPASO ENTRE CUENTAS\s*\/)/i.test(l.concepto.trim())) {
    return revision(props);
  }
  const key = JSON.stringify([cuenta, l.id, l.versionLinea, l.version, organizationId, userId, generation, solicitud]);
  return <Panel key={key} {...props} solicitud={solicitud} />;
}

const avisos: Partial<Record<ParFx["estado"], string>> = {
  existente: "Ya hay un posible traspaso en el auxiliar. Comprueba ambos movimientos y vincula los existentes.",
  ambiguo: "Hay más de una coincidencia. Comprueba fecha, cuentas y referencia con Tesorería.",
  parcial: "Hay un vínculo parcial. Revisa los dos auxiliares antes de continuar.",
  bloqueado: "El traspaso no está disponible. Revisa los periodos y el soporte de ambas cuentas.",
};

function Candidato({ par, revisar, cerrado, abono }: { par: ParFx; revisar: () => void; cerrado?: boolean; abono: boolean }) {
  const disponible = par.estado === "disponible" && par.destino && par.contraparte;
  return (
    <>
      <ResumenTraspasoHistorico par={par} abonoSuelto={abono && !par.destino} />
      <p role="status">{par.aviso || avisos[par.estado] ||
        "Relacionar las líneas conserva los saldos. Registrar el traspaso actualiza ambos auxiliares y vincula las dos líneas."}</p>
      {par.folio && <p>Folio · {par.folio}</p>}
      {disponible && !cerrado && <Button type="button" onClick={revisar}>
        {par.recuperado ? "Revisar vínculos faltantes" : "Revisar traspaso"}
      </Button>}
    </>
  );
}

function VolverALinea({ cuenta, linea }: SeleccionFx) {
  const parametros = new URLSearchParams({ cuenta, mes: linea.fecha.slice(0, 7), linea: linea.id });
  return <Link className="inline-block py-1 text-primary underline" to={"?" + parametros}>Volver a la línea bancaria</Link>;
}

type Contexto = Props & { solicitud: string };
type Control = ReturnType<typeof useTraspasoHistorico>;

function Panel(props: Contexto) {
  const { solicitud, editar, children, linea } = props;
  const control = useTraspasoHistorico(props, solicitud, editar);
  const { consulta, acuse } = control;
  if (consulta.isLoading) return <><Barra {...props} /><p role="status">Comprobando movimientos entre cuentas…</p></>;
  if (consulta.isError && acuse === undefined) {
    const sensible = solicitud || (linea.revision?.naturaleza === "Traspaso" && linea.vinculos.length);
    return (
      <>
        <Barra {...props} />
        {props.soporte}
        <p role="alert">{avisoFx(consulta.error)}</p>
        <Button type="button" variant="outline" onClick={() => void consulta.refetch()}>Volver a consultar el traspaso</Button>
        {solicitud ? <VolverALinea {...props} /> : !sensible && children?.(true)}
      </>
    );
  }
  const { propuesta, par, detalle } = consulta.data ?? {};
  if (!propuesta && !detalle && !par && acuse === undefined) return revision(props, true);
  return <Operacion props={props} control={control} />;
}

function useRevisionActiva(alRevisarTraspaso: Props["alRevisarTraspaso"]) {
  useLayoutEffect(() => {
    alRevisarTraspaso?.(true);
    return () => alRevisarTraspaso?.(false);
  }, [alRevisarTraspaso]);
}

function Operacion({ props, control }: { props: Contexto; control: Control }) {
  const { solicitud } = props;
  useRevisionActiva(props.alRevisarTraspaso);
  const { consulta, ocupado, error, acuse } = control;
  const ocupadoAhora = ocupado || props.ocupado || consulta.isFetching;
  const registrado = acuse ?? consulta.data?.detalle;
  return (
    <>
      {!registrado && <Barra {...props} />}
      <fieldset data-traspaso="" className="lc-section min-w-0 space-y-3 [overflow-wrap:anywhere]" disabled={ocupadoAhora} aria-busy={ocupadoAhora}>
        <legend className={registrado ? "sr-only" : "font-medium"}>Traspaso entre cuentas propias</legend>
        <Contenido props={props} control={control} />
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {solicitud && !registrado && <VolverALinea {...props} />}
      </fieldset>
      {!registrado && <Opciones props={props} control={control} />}
    </>
  );
}

function Opciones({ props, control }: { props: Contexto; control: Control }) {
  const { solicitud, children } = props;
  const { vista, consulta } = control;
  return (
    <>
      {props.soporte && (
        <details className="lc-section space-y-2">
          <summary className="cursor-pointer py-2 font-medium">Ver soporte e historial</summary>
          {props.soporte}
        </details>
      )}
      {!solicitud && !vista && consulta.data?.par && (
        <details className="lc-section">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">Otras opciones de conciliación</summary>
          {children?.(true)}
        </details>
      )}
    </>
  );
}

function Contenido({ props, control }: { props: Contexto; control: Control }) {
  const { cerrado, editar } = props;
  const { vista, solicitar, volver, acuse, consulta } = control;
  const { propuesta, par } = consulta.data ?? {};
  const detalle = acuse ?? consulta.data?.detalle;
  const acciones = { decidir: solicitar, editar, volver };
  const pendiente = propuesta?.estado === "pendiente" && acuse !== null;
  const previa = pendiente ? propuesta.resumen : vista;
  if (detalle) return <RegistroTraspasoHistorico key={detalle.version} detalle={detalle} cerrado={cerrado}
    volverAMovimientos={props.volverAMovimientos} {...acciones}>
    {props.descarga}
    {props.soporte}
  </RegistroTraspasoHistorico>;
  if (previa && !cerrado) return <DecisionTraspasoHistorico key={previa.version} vista={previa} propuesta={propuesta} {...acciones} />;
  if (par) return <Candidato par={par} cerrado={cerrado} abono={props.linea.importe > 0} revisar={() => void solicitar({ accion: "vista", par })} />;
  return <p role="status">{acuse === null || propuesta?.estado === "rechazada" ? "Propuesta rechazada. Se conservaron ambos saldos."
    : "La propuesta venció, cambió o el periodo está cerrado. Revisa el historial antes de preparar otra."}</p>;
}
