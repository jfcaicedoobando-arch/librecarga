import { useId, useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router";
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
import { centavos, resto } from "../domain/evidencia";
import { formatoImporteRevision as importe } from "../domain/import/importesRevision";
import type { CapturaPago, OrigenPago, RevisionPago, VistaPago } from "../services/pagoHistorico";
import { usePagoHistorico, type PropsPagoHistorico as Props, type OpcionesPagoHistorico } from "../hooks/usePagoHistorico";
import { CompararAnticipo } from "./CompararAnticipo";

export default function PagoHistorico(props: Props) {
  const router = useInRouterContext();
  const l = props.linea;
  if (!router || l.importe >= 0 || !l.statementId || !l.version || !l.referencia.trim() || l.revision?.aclaracion ||
    l.fecha >= todayLocalISO() || !["USD", "MXN"].includes(props.moneda) || resto(l) < 0) return null;
  return <Acceso {...props} />;
}

function Acceso(props: Props) {
  const { role, canPagarProveedor } = usePermissions();
  const [params] = useSearchParams();
  const { organizationId: org, userId, generation, role: perfil } = captureAuthDataScope();
  if (!org || !userId || !canPagarProveedor || role !== perfil || !revisaBanco(role)) return null;
  const l = props.linea;
  const propuesta = params.get("linea") === l.id ? params.get("ag06") ?? "" : "";
  if (!propuesta && resto(l) === 0) return null;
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

function Decision({ revision, enviar, editar }: {
  revision: RevisionPago; enviar: (aprobar: boolean) => void; editar: () => void;
}) {
  const id = useId();
  const [autoriza, marcar] = useState(false);
  const [rechazo, rechazar] = useState(false);
  const r = revision.resumen;
  return (
    <>
      {r.accion === "anticipo_proveedor" ? <CompararAnticipo r={r} /> : <Comparar r={r} />}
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
              {r.accion === "anticipo_proveedor"
                ? "Verifiqué la orden, el proveedor, el desglose, las fechas y que existe un solo cargo."
                : "Verifiqué la orden, el beneficiario y el desglose. El pago ya ocurrió y no está registrado."}
            </Label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!autoriza} onClick={() => enviar(true)}>
              {r.accion === "anticipo_proveedor" ? "Confirmar aplicación del anticipo" : "Confirmar registro y vínculo"}
            </Button>
            {revision.versionMcp
              ? <Button type="button" variant="outline" onClick={() => rechazar(true)}>Rechazar propuesta</Button>
              : <Button type="button" variant="outline" onClick={editar}>Editar datos</Button>}
          </div>
        </>
      )}
    </>
  );
}

function Editor(op: OpcionesPagoHistorico) {
  const [abierto, abrir] = useState(Boolean(op.propuesta));
  const p = usePagoHistorico(op);
  const falta = validar(p.campos, op);
  if (p.mensaje) return <p role="status" className="lc-section">{p.mensaje}</p>;
  if (!abierto) return <Button type="button" variant="outline" size="sm" onClick={() => abrir(true)}>Registrar pago histórico</Button>;
  const revision = p.revision;
  return (
    <fieldset className="lc-section min-w-0 space-y-3" disabled={p.ocupado} aria-busy={p.ocupado}>
      <legend className="font-medium">{revision?.resumen.accion === "anticipo_proveedor"
        ? "Aplicar anticipo a compras posteriores" : "Registrar pago histórico"}</legend>
      <p>Este cargo ya aparece en el banco. El registro reduce la deuda con el proveedor sin enviar otra transferencia.</p>
      {p.consultando && <p role="status">Consultando la propuesta…</p>}
      {p.errorConsulta && <p role="alert">{p.errorConsulta}</p>}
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
