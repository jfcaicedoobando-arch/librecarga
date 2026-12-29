/**
 * Estado crudo del formulario de pago a proveedor (campos + precarga).
 * Extraído v13.395.0 para mantener la complejidad del hook principal baja.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Database } from "@/integrations/supabase/types";

type OrigenProveedor = Database["public"]["Enums"]["origen_proveedor"] | null;
import { defaultMetodo } from "@/features/cxp/components/pagoProveedorHelpers";
import {
  valoresInicialesCreacion,
  valoresInicialesEdicion,
  type PagoEditable,
} from "./usePagoProveedorForm.editar";

type Moneda = Database["public"]["Enums"]["moneda"];

interface FacturaBase {
  id: string;
  saldo: number;
  moneda: Moneda;
  tipo_cambio_usd?: number | null;
  proveedor_origen: OrigenProveedor;
}

const VACIO_TOCADOS: CamposTocadosPago = { tc: false, diffMxn: false, cuentaId: false };

export interface CamposTocadosPago {
  tc: boolean;
  diffMxn: boolean;
  cuentaId: boolean;
}

/**
 * Campos del pago a proveedor que el usuario tocó a mano.
 *
 * El T/C, la diferencia cambiaria y la cuenta bancaria se PRECARGAN solos
 * (DOF del día, sugerencia y preselección de cuenta). Comparar su valor contra
 * el baseline marcaría "cambios sin guardar" sólo por abrir el formulario, así
 * que el aviso de descarte sólo los considera cuando hubo captura real.
 */
export function useCamposTocadosPago(open: boolean, pagoEditarId: string | null) {
  const [tocados, setTocados] = useState<CamposTocadosPago>(VACIO_TOCADOS);

  useEffect(() => {
    setTocados(VACIO_TOCADOS);
  }, [open, pagoEditarId]);

  const marcar = useCallback((campo: keyof CamposTocadosPago) => {
    setTocados((t) => (t[campo] ? t : { ...t, [campo]: true }));
  }, []);

  return { tocados, marcar };
}

export function usePagoProveedorCampos(
  factura: FacturaBase | null,
  open: boolean,
  hoy: string,
  pagoEditar: PagoEditable | null,
) {
  const [fecha, setFecha] = useState(hoy);
  const [monto, setMonto] = useState("");
  const [montoCapturado, setMontoCapturado] = useState(false);
  const setMontoManual = useCallback((valor: string) => {
    setMontoCapturado(true);
    setMonto(valor);
  }, []);
  const [moneda, setMoneda] = useState<Moneda>("MXN");
  const [tc, setTc] = useState("");
  const [metodo, setMetodo] = useState<string>("Transferencia");
  const [referencia, setReferencia] = useState("");
  const [notas, setNotas] = useState("");
  const [diffMxn, setDiffMxn] = useState<string>("");
  const [cuentaId, setCuentaId] = useState<string>("");

  const pagoEditarId = pagoEditar?.id ?? null;
  // Guardamos el pago en un ref: la precarga sólo debe re-ejecutarse cuando
  // cambia su `id` (no en cada nueva referencia del objeto), y así el effect
  // declara todas sus dependencias sin desactivar reglas de React.
  const pagoEditarRef = useRef(pagoEditar);
  pagoEditarRef.current = pagoEditar;

  // A-6 (auditoría v14): espejo del patrón FE-02 de CxC. El diálogo invalida
  // la query de la factura al abrirse (B-037); si el refetch trae un objeto
  // nuevo (saldo actualizado por otro usuario), el efecto de precarga se
  // re-ejecutaba y PISABA lo que el usuario ya había capturado. Se inicializa
  // una sola vez por apertura (llave = open + factura.id + pagoEditarId).
  const initKey = factura ? `${factura.id}:${pagoEditarId ?? "nuevo"}` : null;

  // MNY: baseline "sin cambios" con el que abrió el formulario. Antes el
  // diálogo marcaba cambios sólo porque el monto viene prellenado con el saldo,
  // y abrir/cerrar ya pedía confirmar "descartar cambios".
  const [precarga, setPrecarga] = useState<{ clave: string; valores: Record<string, string> } | null>(null);
  const valoresIniciales = precarga?.clave === initKey ? precarga.valores : null;

  useEffect(() => {
    if (!factura || !open || !initKey) {
      setPrecarga(null);
      setMontoCapturado(false);
      return;
    }
    if (valoresIniciales) return;
    setMontoCapturado(false);
    const pago = pagoEditarRef.current;
    const v = pago
      ? valoresInicialesEdicion(pago)
      : valoresInicialesCreacion(factura, hoy, defaultMetodo(factura.proveedor_origen));
    setFecha(v.fecha);
    setMonto(v.monto);
    setMoneda(v.moneda);
    setTc(v.tc);
    setMetodo(v.metodo);
    setReferencia(v.referencia);
    setNotas(v.notas);
    setDiffMxn(v.diffMxn);
    if (pago) setCuentaId(v.cuentaId);
    setPrecarga({ clave: initKey, valores: { ...v } });
  }, [factura, open, hoy, pagoEditarId, initKey, valoresIniciales]);

  return {
    fecha, setFecha, monto, setMonto, setMontoManual, montoCapturado, moneda, setMoneda, tc, setTc,
    metodo, setMetodo, referencia, setReferencia, notas, setNotas,
    diffMxn, setDiffMxn, cuentaId, setCuentaId, pagoEditarId, valoresIniciales,
    camposListos: open && valoresIniciales !== null,
  };
}

