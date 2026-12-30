import { lazy, Suspense, useState, type ReactNode } from "react";
import { useInRouterContext, useSearchParams } from "react-router";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { bancoPdf, terminacionPdf, type CuentaPdf } from "../../domain/estadoPdf";
import { fechaHistorica, type Apunte, type Bandeja, type Linea } from "../../domain/evidencia";
import type { AbrirRevision } from "../ApuntesExcluidos";

const EditorAg19 = lazy(() => import("./EditorAg19"));

export type OrigenCobro = {
  cuenta: string;
  linea: Linea;
  datos: Bandeja;
  ocupado: boolean;
  editable: boolean;
  editar: (sucia: boolean) => void;
};
type Props = OrigenCobro & { datosCuenta?: CuentaPdf; children: (abrir?: AbrirRevision) => ReactNode };

function admiteCuenta(c: CuentaPdf | undefined, id: string) {
  return c?.id === id && c.moneda === "USD" && bancoPdf(c.banco) === "BBVA" && terminacionPdf(c) === "5614";
}

// El servidor vuelve a validar empresa, cuenta, documento, periodo y estado de la línea.
export function CobroAg19(props: Props) {
  const router = useInRouterContext();
  const { datosCuenta, cuenta, linea, datos } = props;
  if (!router || !admiteCuenta(datosCuenta, cuenta) || datos.moneda !== "USD" || !linea.fecha.startsWith("2026-08-")
    || linea.importe <= 0 || !linea.statementId || !linea.version) return props.children();
  return <Acceso {...props} />;
}

function Acceso(props: Props) {
  const [params] = useSearchParams();
  const { organization, loading } = useOrganization();
  const { organizationId, userId, generation, role } = captureAuthDataScope();
  if (loading || !userId || !organizationId || props.datosCuenta?.organization_id !== organizationId
      || organization?.nombre.trim().toLowerCase() !== "elogistix"
      || !role || !["admin", "admin_org", "contador", "super_admin"].includes(role)) return props.children();
  const l = props.linea;
  const solicitud = params.get("linea") === l.id ? params.get("ag19") ?? "" : "";
  const key = JSON.stringify([organizationId, userId, generation, role, props.cuenta, l.id, l.version, l.versionLinea, solicitud]);
  return <Revision key={key} {...props} solicitud={solicitud} />;
}

function permiteEditar({ editable, linea: l, datos }: Props) {
  return editable && !l.vinculos.length && !l.revision?.historica && !l.revision?.contraparte && !l.revision?.aclaracion
    && !fechaHistorica(datos, l.fecha) && (!datos.cierre || datos.cierre < l.fecha)
    && !datos.fechasLotePendiente?.includes(l.fecha);
}

function Revision(props: Props & { solicitud: string }) {
  const [inicio, iniciar] = useState<{ apunte?: Apunte }>();
  const { solicitud, linea, children, editar } = props;
  const activo = !!solicitud || !!inicio;
  const abrir: AbrirRevision = apunte => iniciar({ apunte });
  const editable = permiteEditar(props);
  const salir = () => { editar(false); iniciar(undefined); };
  // Ocultar sin desmontar los filtros y la captura normal durante la revisión.
  return <>
    {(activo || linea.vinculos.length > 0) &&
      <Suspense fallback={<p role="status">Consultando el expediente del abono…</p>}>
        <EditorAg19 {...props} editable={editable} apunte={inicio?.apunte} activo={activo} salir={salir} />
      </Suspense>}
    <div hidden={activo} className="space-y-3">{children(editable ? abrir : undefined)}</div>
  </>;
}
