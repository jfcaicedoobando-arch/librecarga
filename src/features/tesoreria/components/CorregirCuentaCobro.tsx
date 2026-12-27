import { useState } from "react";
import { ROUTES } from "@/constants/routes";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { usePilotoBancario } from "@/hooks/shared/usePilotoBancario";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { useAuth } from "@/lib/contexts/AuthContext";
import { revisaBanco } from "@/lib/conciliacion2027";
import { queryKeys } from "@/lib/query";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { esAnteriorAlCorte } from "@/lib/domain/corteSaldo";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { esperaMovimientoBancario, type PagoDetalle } from "../domain/pagoDetalle";
import { useCuentasBancarias } from "../hooks/useTesoreriaCuentas";
import { corregirCuentaCobro } from "../services/corregirCuentaCobro";

interface Props { detalle: PagoDetalle }

export function CorregirCuentaCobro({ detalle }: Props) {
  const { role } = usePermissions();
  const { user } = useAuth();
  const piloto = usePilotoBancario();
  const { organizationId } = useOrgFilter();
  if (piloto !== true || !organizationId || !user || !revisaBanco(role)
    || !esperaMovimientoBancario(detalle.pago.metodo_pago)) return null;
  return <EditorCuenta key={JSON.stringify([organizationId, user.id, role, detalle.pago.id])} detalle={detalle} />;
}

function validarVista(detalle: PagoDetalle, r: Awaited<ReturnType<typeof corregirCuentaCobro>>) {
  if (r.estado !== "propuesta") return;
  const { pago, movimiento } = detalle;
  if (r.origen !== pago.cuenta_bancaria_id || r.movimiento !== (movimiento?.id ?? null)
    || r.fecha !== pago.fecha || r.importe !== pago.monto || r.moneda !== pago.moneda) {
    throw new Error("El cobro cambió. Vuelve a abrir el detalle para revisar la nueva versión.");
  }
}

function useOpciones(pago: PagoDetalle["pago"], banco: string) {
  const cuentas = useCuentasBancarias();
  const destino = cuentas.data?.find(c => c.id === banco);
  const original = cuentas.data?.find(c => c.id === pago.cuenta_bancaria_id);
  const opciones = cuentas.data?.filter(c => c.id !== pago.cuenta_bancaria_id && c.moneda === pago.moneda) ?? [];
  const previo = [destino, original].find(c => esAnteriorAlCorte(pago.fecha, c?.fecha_saldo_inicial));
  const actual = original ? etiquetaCuenta(original) : pago.cuenta_alias || "Por identificar";
  return { cuentas, destino, opciones, previo, actual, sinOpciones: cuentas.isSuccess && !opciones.length };
}

function puedeEnviar(ocupado: boolean, opciones: ReturnType<typeof useOpciones>, version: string, motivo: string) {
  return !ocupado && !opciones.previo && !!opciones.destino && !opciones.cuentas.isError
    && (!version || motivo.trim().length >= 10);
}

function EditorCuenta({ detalle }: Props) {
  const { pago } = detalle;
  const [abierto, abrir] = useState(false);
  const [banco, elegir] = useState("");
  const [motivo, anotar] = useState("");
  const [version, proponer] = useState("");
  const [ocupado, esperar] = useState(false);
  const [aviso, informar] = useState("");
  const [error, advertir] = useState("");
  const query = useQueryClient();
  const consulta = useOpciones(pago, banco);
  const { cuentas, destino, opciones, previo, actual } = consulta;
  const habilitado = puedeEnviar(ocupado, consulta, version, motivo);

  function limpiar() {
    proponer("");
    anotar("");
    elegir("");
    advertir("");
    informar("");
  }

  async function revisar() {
    if (!habilitado) return;
    const scope = captureAuthOperationScope();
    esperar(true);
    advertir("");
    try {
      const r = await corregirCuentaCobro(pago.id, banco, version ? { version, motivo } : undefined);
      if (!scope.isCurrent()) return;
      validarVista(detalle, r);
      if (r.estado === "propuesta") {
        proponer(r.version);
        return;
      }
      limpiar();
      abrir(false);
      informar(r.estado === "registrado" ? "Cuenta registrada. Falta el cotejo bancario." : "La cuenta ya estaba registrada.");
      void query.invalidateQueries({ queryKey: queryKeys.tesoreria.all });
      void query.invalidateQueries({ queryKey: queryKeys.facturacion.all });
    } catch (e) {
      if (!scope.isCurrent()) return;
      proponer("");
      advertir(e instanceof Error ? e.message : "Actualiza el cobro antes de reintentar.");
    } finally {
      if (scope.isCurrent()) esperar(false);
    }
  }

  if (!abierto) return <div className="space-y-2">
    {aviso && <p role="status">{aviso}</p>}
    <Button variant="outline" onClick={() => { limpiar(); abrir(true); }}>
      {pago.cuenta_bancaria_id ? "Corregir cuenta del cobro" : "Identificar banco del cobro"}
    </Button>
  </div>;
  return <section className="space-y-3 rounded-md border p-3 text-body-sm">
    <p>{pago.contraparte} · {formatDate(pago.fecha)} · {formatCurrency(pago.monto, pago.moneda)}</p>
    <p>Cuenta actual · {actual}</p>
    <Label htmlFor="cuenta-cobro-correccion">Cuenta donde se recibió el depósito</Label>
    <Select value={banco || undefined} disabled={ocupado || !!version || cuentas.isError} onValueChange={id => { elegir(id); advertir(""); }}>
      <SelectTrigger id="cuenta-cobro-correccion" className="h-auto min-h-11 text-left [&>span]:line-clamp-none">
        <SelectValue placeholder="Selecciona una cuenta" />
      </SelectTrigger>
      <SelectContent>{opciones.map(c => <SelectItem key={c.id} value={c.id}>
        {etiquetaCuenta(c)}{c.fecha_saldo_inicial && ` · Inicia el ${formatDate(c.fecha_saldo_inicial)}`}
        {esAnteriorAlCorte(pago.fecha, c.fecha_saldo_inicial) && " · Posterior al cobro"}
      </SelectItem>)}</SelectContent>
    </Select>
    {cuentas.isError && <Button variant="outline" onClick={() => void cuentas.refetch()}>Reintentar cuentas</Button>}
    {consulta.sinOpciones && <p>No hay otra cuenta activa de esa moneda.</p>}
    {previo && <div role="alert" className="space-y-2 rounded-md border border-warning/30 bg-warning/10 p-3">
      <p>El cobro del <strong>{formatDate(pago.fecha)}</strong> es anterior a la apertura del <strong>{formatDate(previo.fecha_saldo_inicial)}</strong> en {etiquetaCuenta(previo)}.
        {" "}No registres otro abono. Envía el soporte a Contabilidad para cotejar en LibrePaq el saldo de apertura.</p>
      <a className="inline-block font-medium underline underline-offset-4" target="_blank" rel="noopener noreferrer"
        href={`${ROUTES.TESORERIA_CONCILIACION}?${new URLSearchParams({ cuenta: previo.id, mes: pago.fecha.slice(0, 7) })}`}>
        Ver {formatDate(pago.fecha, "MMMM")} en {etiquetaCuenta(previo)} (nueva pestaña)
      </a>
    </div>}
    {version && !previo && <div className="space-y-2">
      <p role="status">{pago.cuenta_bancaria_id ? "Se retirará el abono de la cuenta actual y se registrará" : "Se registrará un abono"} en {destino && etiquetaCuenta(destino)}. El importe, la factura y el complemento se conservan.</p>
      <Label htmlFor="motivo-cuenta-cobro">Motivo y referencia del comprobante</Label>
      <Textarea id="motivo-cuenta-cobro" minLength={10} maxLength={500} disabled={ocupado} value={motivo} onChange={e => anotar(e.target.value)} />
      <p>Escribe al menos 10 caracteres. Omite datos bancarios completos.</p>
    </div>}
    {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={ocupado} onClick={() => { limpiar(); abrir(false); }}>Cancelar</Button>
      <Button disabled={!habilitado} onClick={revisar}>
        {version ? "Confirmar cuenta" : "Revisar cambio"}
      </Button>
    </div>
  </section>;
}
