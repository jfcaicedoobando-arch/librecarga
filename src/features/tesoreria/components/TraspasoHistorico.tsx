import type { ReactNode } from "react";
import { Link, useInRouterContext, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Constants } from "@/integrations/supabase/types";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { revisaBanco } from "@/lib/conciliacion2027";
import type { ParFx, SeleccionFx } from "../domain/traspasoHistorico";
import { useTraspasoHistorico } from "../hooks/useTraspasoHistorico";
import { avisoFx } from "../services/traspasoHistorico";
import { DecisionTraspasoHistorico, RegistroTraspasoHistorico } from "./DecisionTraspasoHistorico";
import { ResumenTraspasoHistorico } from "./ResumenTraspasoHistorico";

interface Props extends SeleccionFx {
  cerrado?: boolean;
  ocupado?: boolean;
  editar?: (sucia: boolean) => void;
  children?: (divisas: boolean) => ReactNode;
}

export function TraspasoHistorico(props: Props) {
  const router = useInRouterContext();
  const { linea, moneda, children } = props;
  if (!router || !linea.statementId || !linea.version || !["USD", "MXN"].includes(moneda)) return children?.(false);
  return <Acceso {...props} />;
}

function Acceso(props: Props) {
  const [params] = useSearchParams();
  const { organizationId, userId, role, generation } = captureAuthDataScope();
  const { cuenta, linea: l, children } = props;
  const perfil = Constants.public.Enums.app_role.find(r => r === role);
  if (!organizationId || !userId || !revisaBanco(perfil)) return children?.(false);
  const solicitud = params.get("linea") === l.id ? params.get("fx") ?? "" : "";
  if (!solicitud && l.revision?.naturaleza !== "Traspaso" && !/^E(62|57) TRASPASO ENTRE CUENTAS$/.test(l.concepto)) {
    return children?.(false);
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
      {disponible && !cerrado && <Button type="button" onClick={revisar}>Revisar traspaso</Button>}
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
  if (consulta.isLoading) return <p role="status">Comprobando movimientos entre cuentas…</p>;
  if (consulta.isError && acuse === undefined) {
    const sensible = solicitud || (linea.revision?.naturaleza === "Traspaso" && linea.vinculos.length);
    return (
      <>
        <p role="alert">{avisoFx(consulta.error)}</p>
        <Button type="button" variant="outline" onClick={() => void consulta.refetch()}>Volver a consultar el traspaso</Button>
        {solicitud ? <VolverALinea {...props} /> : !sensible && children?.(true)}
      </>
    );
  }
  const { propuesta, par, detalle } = consulta.data ?? {};
  if (!propuesta && !detalle && !par && acuse === undefined) return children?.(true);
  return <Operacion props={props} control={control} />;
}

function Operacion({ props, control }: { props: Contexto; control: Control }) {
  const { solicitud, children } = props;
  const { consulta, ocupado, error, acuse, vista } = control;
  const ocupadoAhora = ocupado || props.ocupado || consulta.isFetching;
  return (
    <>
      <fieldset className="lc-section min-w-0 space-y-3 [overflow-wrap:anywhere]" disabled={ocupadoAhora} aria-busy={ocupadoAhora}>
        <legend className="font-medium">Traspaso entre cuentas propias</legend>
        <Contenido props={props} control={control} />
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {solicitud && <VolverALinea {...props} />}
      </fieldset>
      {!solicitud && !vista && !acuse && consulta.data?.par && (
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
  if (detalle) return <RegistroTraspasoHistorico key={detalle.version} detalle={detalle} cerrado={cerrado} {...acciones} />;
  if (previa && !cerrado) return <DecisionTraspasoHistorico key={previa.version} vista={previa} propuesta={propuesta} {...acciones} />;
  if (par) return <Candidato par={par} cerrado={cerrado} abono={props.linea.importe > 0} revisar={() => void solicitar({ accion: "vista", par })} />;
  return <p role="status">{acuse === null || propuesta?.estado === "rechazada" ? "Propuesta rechazada. Se conservaron ambos saldos."
    : "La propuesta venció, cambió o el periodo está cerrado. Revisa el historial antes de preparar otra."}</p>;
}
