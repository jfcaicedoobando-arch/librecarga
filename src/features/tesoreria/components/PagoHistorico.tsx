import { useId, useRef, useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { revisaBanco } from "@/lib/conciliacion2027";
import { todayLocalISO } from "@/lib/date/today";
import { formatDate } from "@/lib/formatters";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { queryKeys } from "@/lib/query";
import { centavos, resto } from "../domain/evidencia";
import { formatoImporteRevision as importe } from "../domain/import/importesRevision";
import {
  decidirPago, ErrorHistorico, revisarPago, revisarPropuesta,
  type CapturaPago, type OrigenPago, type RevisionPago, type VistaPago,
} from "../services/pagoHistorico";

type Props = OrigenPago & { editar?: (sucia: boolean) => void };
type Opciones = Props & { org: string; propuesta: string };
const vacio: CapturaPago = { folio: "", importe: "", tipoCambio: "", soporte: "", motivo: "" };
const errorSeguro = (e: unknown) => e instanceof ErrorHistorico ? e.message :
  "No se pudo verificar el resultado. Consulta el historial y la factura antes de reintentar.";

export default function PagoHistorico(props: Props) {
  const router = useInRouterContext();
  const l = props.linea;
  if (!router || l.importe >= 0 || !l.statementId || !l.version || !l.referencia.trim() || l.revision?.aclaracion ||
    l.fecha >= todayLocalISO() || !["USD", "MXN"].includes(props.moneda) || resto(l) <= 0) return null;
  return <Acceso {...props} />;
}

function Acceso(props: Props) {
  const { role, canPagarProveedor } = usePermissions();
  const [params] = useSearchParams();
  const { organizationId: org, userId, generation, role: perfil } = captureAuthDataScope();
  if (!org || !userId || !canPagarProveedor || role !== perfil || !revisaBanco(role)) return null;
  const l = props.linea;
  const propuesta = params.get("linea") === l.id ? params.get("ag06") ?? "" : "";
  const key = JSON.stringify([org, userId, role, generation, props.cuenta, l.id, l.version, l.versionLinea, resto(l), propuesta]);
  return <Editor key={key} {...props} org={org} propuesta={propuesta} />;
}

function validar(c: CapturaPago, origen: OrigenPago) {
  if (!c.folio.trim()) return "Escribe el folio interno de la factura aprobada.";
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(c.importe) || Number(c.importe) <= 0) return "Indica un importe con hasta dos decimales.";
  if (centavos(Number(c.importe)) > resto(origen.linea)) return "El importe supera lo pendiente de vincular al banco.";
  if (origen.moneda === "USD" && (!/^\d{1,3}(\.\d{1,6})?$/.test(c.tipoCambio) || Number(c.tipoCambio) <= 1)) {
    return "Indica los pesos por dólar del pago, con hasta seis decimales.";
  }
  if (c.soporte.trim().length < 12 || c.motivo.trim().length < 12) return "Describe el soporte y el motivo con al menos 12 caracteres cada uno.";
}

function Captura({ campos, cambiar, origen }: {
  campos: CapturaPago; cambiar: (c: CapturaPago) => void; origen: OrigenPago;
}) {
  const id = useId();
  const campo = (k: keyof CapturaPago) => ({
    value: campos[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      cambiar({ ...campos, [k]: e.target.value }),
  });
  return (
    <>
      <p>Usa el desglose de la orden bancaria para registrar sólo la parte que falta en la factura.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><Label htmlFor={id + "folio"}>Folio interno de la factura</Label>
          <Input id={id + "folio"} {...campo("folio")} placeholder="FP-000000" maxLength={60} /></div>
        <div><Label htmlFor={id + "importe"}>Importe del pago ({origen.moneda})</Label>
          <Input id={id + "importe"} {...campo("importe")} inputMode="decimal" placeholder="0.00" /></div>
        {origen.moneda === "USD" && (
          <div><Label htmlFor={id + "tipoCambio"}>Tipo de cambio del pago</Label>
            <Input id={id + "tipoCambio"} {...campo("tipoCambio")} inputMode="decimal" placeholder="MXN por USD" /></div>
        )}
      </div>
      <div><Label htmlFor={id + "soporte"}>Orden o soporte de la remesa</Label>
        <Input id={id + "soporte"} {...campo("soporte")} maxLength={400} placeholder="Folio y beneficiario según el desglose" /></div>
      <div><Label htmlFor={id + "motivo"}>Motivo de la corrección</Label>
        <Textarea id={id + "motivo"} {...campo("motivo")} rows={2} maxLength={400} /></div>
    </>
  );
}

function Comparar({ r }: { r: VistaPago }) {
  const monto = (n: number) => importe(n, r.moneda);
  const filas = [
    ["Saldo de la factura", r.cartera, r.carteraFinal],
    ["Pendiente de vincular", r.pendienteBanco, r.remanenteBanco],
    ["Saldo actual del auxiliar", r.saldo, r.saldoFinal],
  ] as const;
  return (
    <div className="lc-comparison space-y-2 [overflow-wrap:anywhere]">
      <p className="font-medium">{r.tercero} · {r.folioInterno} · {r.documento}</p>
      <p>Pago del {formatDate(r.fecha)} por <strong>{monto(r.importe)}</strong>
        {r.moneda === "USD" && <> a {r.tipoCambio} MXN por USD</>}.</p>
      <dl className="space-y-1">
        {filas.map(([nombre, antes, despues]) => (
          <div key={nombre} className="flex flex-wrap justify-between gap-1">
            <dt>{nombre}</dt>
            <dd className="tabular-nums">{monto(antes)} → <strong>{monto(despues)}</strong></dd>
          </div>
        ))}
      </dl>
      {r.saldoFinal < 0 && <p className="font-medium">El auxiliar quedará en negativo. Esta excepción sólo documenta un cargo anterior del estado de cuenta.</p>}
      <p><strong>Soporte</strong> · {r.soporte}</p>
      <p><strong>Motivo</strong> · {r.motivo}</p>
    </div>
  );
}

function usePago(op: Opciones) {
  const { org, propuesta } = op;
  const sesion = captureAuthDataScope();
  const cliente = useQueryClient();
  const [campos, cambiar] = useState(vacio);
  const [manual, revisar] = useState<RevisionPago>();
  const [aviso, avisar] = useState("");
  const [acuse, terminar] = useState("");
  const [ocupado, esperar] = useState(false);
  const peticion = useRef(false);
  const clave = queryKeys.tesoreria.pagoHistorico(org, sesion.userId, sesion.generation, propuesta, {
    cuenta: op.cuenta, linea: op.linea.id, version: op.linea.versionLinea, documento: op.linea.version, resto: resto(op.linea),
  });
  const consulta = useQuery({
    queryKey: clave,
    enabled: Boolean(propuesta) && !acuse, retry: false, gcTime: 0, staleTime: Infinity,
    queryFn: async () => {
      sesion.assertCurrent();
      const rev = await revisarPropuesta(propuesta, op);
      sesion.assertCurrent();
      return rev;
    },
  });
  const revision = propuesta ? consulta.data?.revision : manual;
  async function enviar(aprobar?: boolean) {
    if (peticion.current || acuse || !sesion.isCurrent()) return;
    peticion.current = true;
    esperar(true);
    avisar("");
    try {
      if (aprobar === undefined) {
        const r = await revisarPago(op, campos);
        if (sesion.isCurrent()) revisar(r);
        return;
      }
      if (!revision) return;
      const r = await decidirPago(org, revision, aprobar);
      if (!sesion.isCurrent()) return;
      const titulo = r ? "Pago registrado y vinculado. Quedan " + importe(r.remanenteBanco, op.moneda) + " por vincular."
        : "Propuesta rechazada. No se registró ningún pago.";
      terminar(titulo);
      notifySuccess(undefined, { title: titulo });
      op.editar?.(false);
      if (r) {
        for (const queryKey of [queryKeys.tesoreria.all, queryKeys.cxp.all, queryKeys.proveedorFacturas.all,
          queryKeys.bandejas.all, queryKeys.proveedores.all, queryKeys.embarques.all]) {
          void cliente.invalidateQueries({ queryKey, predicate: q => q.queryKey[1] !== clave[1] });
        }
      }
    } catch (e) {
      if (sesion.isCurrent()) avisar(errorSeguro(e));
    } finally {
      peticion.current = false;
      if (sesion.isCurrent()) esperar(false);
    }
  }
  return { campos, cambiar, revision, revisar, ocupado, enviar, aviso, acuse, consulta };
}

function Decision({ revision, enviar, editar }: {
  revision: RevisionPago; enviar: (aprobar: boolean) => void; editar: () => void;
}) {
  const id = useId();
  const [autoriza, marcar] = useState(false);
  const [rechazo, rechazar] = useState(false);
  return (
    <>
      <Comparar r={revision.resumen} />
      {rechazo ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="destructive" onClick={() => enviar(false)}>Confirmar rechazo</Button>
          <Button type="button" variant="outline" onClick={() => rechazar(false)}>Volver a revisar</Button>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2">
            <Checkbox id={id} checked={autoriza} onCheckedChange={v => marcar(v === true)} />
            <Label htmlFor={id} className="font-normal leading-snug">
              Verifiqué la orden, el beneficiario y el desglose. El pago ya ocurrió y no está registrado.
            </Label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!autoriza} onClick={() => enviar(true)}>Confirmar registro y vínculo</Button>
            {revision.versionMcp
              ? <Button type="button" variant="outline" onClick={() => rechazar(true)}>Rechazar propuesta</Button>
              : <Button type="button" variant="outline" onClick={editar}>Editar datos</Button>}
          </div>
        </>
      )}
    </>
  );
}

function Editor(op: Opciones) {
  const [abierto, abrir] = useState(Boolean(op.propuesta));
  const p = usePago(op);
  const falta = validar(p.campos, op);
  const mensaje = p.acuse || p.consulta.data?.estado;
  if (mensaje) return <p role="status" className="lc-section">{mensaje}</p>;
  if (!abierto) return <Button type="button" variant="outline" size="sm" onClick={() => abrir(true)}>Registrar pago histórico</Button>;
  const revision = p.revision;
  return (
    <fieldset className="lc-section min-w-0 space-y-3" disabled={p.ocupado} aria-busy={p.ocupado}>
      <legend className="font-medium">Registrar pago histórico</legend>
      <p>Este cargo ya aparece en el banco. El registro reduce la deuda con el proveedor sin enviar otra transferencia.</p>
      {p.consulta.isLoading && <p role="status">Consultando la propuesta…</p>}
      {p.consulta.isError && <p role="alert">{errorSeguro(p.consulta.error)}</p>}
      {revision && <Decision key={revision.resumen.version} revision={revision} enviar={p.enviar} editar={() => p.revisar(undefined)} />}
      {!op.propuesta && !revision && (
        <>
          <Captura campos={p.campos} cambiar={p.cambiar} origen={op} />
          {falta && <p className="text-muted-foreground" role="status">{falta}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!!falta} onClick={() => void p.enviar()}>Revisar pago histórico</Button>
            <Button type="button" variant="outline" onClick={() => abrir(false)}>Ocultar</Button>
          </div>
        </>
      )}
      {p.aviso && <p role="alert" className="text-destructive">{p.aviso}</p>}
    </fieldset>
  );
}
