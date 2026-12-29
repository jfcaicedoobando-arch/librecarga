/**
 * Estado, validación y envío del pago en lote a proveedor.
 * Extraído v13.450.2 para mantener el diálogo bajo el límite de complejidad.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useCuentasBancarias } from "@/features/tesoreria/hooks";
import { useTcDofPorFecha } from "@/features/catalogos/hooks/useTcDofPorFecha";
import { usePagoProveedorLote } from "@/features/cxp/hooks/usePagoProveedorLote";
import { defaultMetodo, type OrigenProveedor } from "@/features/cxp/components/pagoProveedorHelpers";
import { todayLocalISO } from "@/lib/date/today";
import {
  repartirFifo, validarLote, round2,
  type FacturaLoteCandidata, type RenglonLote,
} from "@/features/cxp/services/pagoProveedorLote";
import { usePayloadRequestId, scopeDePayload } from "@/lib/idempotency";

interface Args {
  open: boolean;
  proveedorId: string;
  proveedorOrigen: OrigenProveedor;
  moneda: string;
  facturas: FacturaLoteCandidata[];
  preflightPendiente?: boolean;
  preflightError?: string | null;
  onOpenChange: (o: boolean) => void;
  onDone: () => void;
}

/**
 * RTC-01: T/C del lote extraído del hook principal para respetar el límite de
 * complejidad. Política: DOF de la fecha de pago, en la moneda del lote (espejo
 * de `useTcLote` en CxC). Sin T/C disponible el envío se bloquea.
 */
function useTcLotePago(open: boolean, moneda: string, fecha: string) {
  const esExtranjera = moneda !== "MXN";
  const pedirTc = open && esExtranjera;
  const { data: tcDofRaw } = useTcDofPorFecha(pedirTc ? fecha : null, pedirTc, "fiscal");
  const tcDof = esExtranjera ? tcDofRaw ?? null : null;
  const tcAplicable = esExtranjera
    ? (moneda === "EUR" ? tcDof?.eurMxn : tcDof?.usdMxn) ?? null
    : null;
  return { esExtranjera, tcDof, tcAplicable, tcBloqueado: esExtranjera && !tcAplicable };
}

export function usePagoLoteState(a: Args) {
  const { data: cuentas = [] } = useCuentasBancarias(true);
  const registrar = usePagoProveedorLote();

  const saldoTotal = useMemo(
    () => round2(a.facturas.reduce((s, f) => s + (f.estado_aprobacion === undefined || f.estado_aprobacion === "aprobada" ? Number(f.saldo || 0) : 0), 0)),
    [a.facturas],
  );

  const [fecha, setFecha] = useState(todayLocalISO());
  const [total, setTotal] = useState("");
  const [metodo, setMetodo] = useState(defaultMetodo(a.proveedorOrigen));
  const [referencia, setReferencia] = useState("");
  const [cuentaId, setCuentaId] = useState("");
  const [notas, setNotas] = useState("");
  const [renglones, setRenglones] = useState<RenglonLote[]>([]);
  // BL-02 (espejo RNF-01 de CxC): llave de idempotencia del lote; se
  // regenera al abrir el diálogo para que cada intento de submit sea
  // distinguible y los reintentos del MISMO submit deduplique en servidor.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  // MNY P1.4: la llave enviada a la RPC se liga al contenido del lote. Un
  // reintento del MISMO payload reenvía la misma llave (deduplica); si el
  // usuario corrige importes, fecha, cuenta o método, la llave se renueva para
  // que el servidor no responda con el lote anterior.
  const reqId = usePayloadRequestId();

  // CXP-NEW-12 (espejo de `usePagoClienteLoteState`): inicializar UNA sola vez
  // por apertura. Antes cualquier refetch en segundo plano de `a.facturas` o del
  // saldo re-ejecutaba este efecto, borraba los importes ya capturados y
  // regeneraba el `requestId`, rompiendo la idempotencia del reintento.
  const inicializadoRef = useRef(false);
  const capturaInicial = useRef<string | null>(null);
  useEffect(() => {
    if (!a.open) {
      inicializadoRef.current = false;
      capturaInicial.current = null;
      return;
    }
    if (inicializadoRef.current || a.preflightPendiente) return;
    inicializadoRef.current = true;
    const fechaIni = todayLocalISO();
    const totalIni = String(saldoTotal);
    const metodoIni = defaultMetodo(a.proveedorOrigen);
    const renglonesIni = repartirFifo(a.facturas, saldoTotal).renglones;
    setFecha(fechaIni);
    setTotal(totalIni);
    setMetodo(metodoIni);
    setReferencia("");
    setCuentaId("");
    setNotas("");
    setRenglones(renglonesIni);
    setRequestId(crypto.randomUUID());
    capturaInicial.current = JSON.stringify([fechaIni, totalIni, metodoIni, "", "", "", renglonesIni]);
  }, [a.open, a.facturas, a.proveedorOrigen, a.preflightPendiente, saldoTotal]);

  const { tcDof, tcAplicable, tcBloqueado } = useTcLotePago(a.open, a.moneda, fecha);

  const totalNum = round2(Number(total) || 0);
  const cuentasMoneda = cuentas.filter((c) => c.moneda === a.moneda);
  const cuenta = cuentas.find((c) => c.id === cuentaId) ?? null;
  const requiereCuenta = metodo !== "Efectivo";

  const { error: errorLote, totalRepartido } = validarLote(a.facturas, renglones, totalNum, {
    requiereCuenta,
    cuentaId: cuentaId || null,
    monedaCuenta: cuenta?.moneda ?? null,
    moneda: a.moneda,
    fecha,
  });
  const error = a.preflightError ?? (tcBloqueado
    ? `Sin tipo de cambio DOF ${a.moneda}/MXN para esta fecha: no se puede registrar el pago en lote.`
    : errorLote);
  const sinAsignar = round2(totalNum - totalRepartido);


  const recalcular = (nuevoTotal: number) => {
    setTotal(nuevoTotal === 0 ? "" : String(nuevoTotal));
    setRenglones(repartirFifo(a.facturas, nuevoTotal).renglones);
  };

  const setMonto = (facturaId: string, monto: number) => {
    setRenglones((prev) =>
      prev.map((r) => (r.factura_id === facturaId ? { ...r, monto: round2(monto) } : r)),
    );
  };

  // MNY P1.2: al pasar a Efectivo se limpia la cuenta seleccionada; nunca se
  // envía una cuenta obsoleta que generaría un cargo bancario inexistente.
  const cambiarMetodo = (v: string) => {
    setMetodo(v);
    if (v === "Efectivo") setCuentaId("");
  };

  const envioEnCursoRef = useRef(false);
  const submit = async () => {
    if (error || envioEnCursoRef.current || registrar.isPending) return;
    envioEnCursoRef.current = true;
    try {
      await registrar.mutateAsync({
        proveedor_id: a.proveedorId,
        fecha_pago: fecha,
        moneda: a.moneda,
        metodo_pago: metodo,
        referencia,
        cuenta_bancaria_id: requiereCuenta ? cuentaId || null : null,
        tipo_cambio_usd: tcAplicable,
        notas,
        // Ola 11 · RNF-05 (espejo RG4-5): el importe de la transferencia viaja a
        // la RPC; la validación exacta también vive en la función.
        importe_recibido: totalNum,
        request_id: reqId.get(
          scopeDePayload([
            requestId, a.proveedorId, fecha, a.moneda, metodo, referencia,
            requiereCuenta ? cuentaId || null : null, tcAplicable, notas, totalNum,
            renglones.map((r) => `${r.factura_id}:${r.monto}`).join(","),
          ]),
        ),
        renglones,
      });
    } catch {
      // RFE-08 (Ola 12): el onError del mutation ya notificó con
      // traducirErrorPagoProveedor + notifyError; aquí sólo se cierra el
      // rechazo de promesa no manejado y el diálogo queda abierto.
      return;
    } finally {
      envioEnCursoRef.current = false;
    }
    a.onOpenChange(false);
    a.onDone();
  };

  return {
    fecha, setFecha, total, metodo, setMetodo: cambiarMetodo, referencia, setReferencia,
    cuentaId, setCuentaId, notas, setNotas, renglones,
    saldoTotal, tcDof, tcAplicable, tcBloqueado, cuentasMoneda, requiereCuenta,
    error, sinAsignar, totalRepartido, recalcular, setMonto, submit,

    isDirty: capturaInicial.current !== null && capturaInicial.current !==
      JSON.stringify([fecha, total, metodo, referencia, cuentaId, notas, renglones]),
    guardando: registrar.isPending,
  };
}
