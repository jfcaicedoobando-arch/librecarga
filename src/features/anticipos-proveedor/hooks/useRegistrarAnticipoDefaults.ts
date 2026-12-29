/**
 * Sugerencias automáticas del formulario "Registrar anticipo".
 *
 * Concentra los efectos de sincronización que antes vivían en el diálogo
 * (proveedor fijo, T/C sugerido y cuenta bancaria por moneda). Las reglas de
 * negocio son funciones puras en `domain/registrarAnticipoPolicy`.
 */
import { useEffect, useMemo, useRef } from "react";
import type { UseFormSetValue } from "react-hook-form";
import { useCuentasBancarias } from "@/features/tesoreria/hooks";
import { useTcDofPorFecha } from "@/features/catalogos/hooks";
import {
  cuentasDeMoneda as filtrarCuentasDeMoneda,
  debeSugerirTc,
  resolverCuentaBancaria,
  tcSugeridoParaMoneda,
  type MonedaAnticipo,
} from "@/features/anticipos-proveedor/domain/registrarAnticipoPolicy";
import type { RegistrarAnticipoFormInput } from "@/features/anticipos-proveedor/components/registrarAnticipo.schema";

// Una sugerencia automática al abrir no es captura del usuario. Los cambios
// de moneda/fecha/método ya marcan sus propios campos como modificados.
const SET_OPTS = { shouldValidate: true, shouldDirty: false } as const;

interface Params {
  open: boolean;
  moneda: MonedaAnticipo;
  /** Fecha del anticipo: define QUÉ DOF se sugiere (MNY P2.7). */
  fechaAnticipo: string | undefined;
  cuentaBancariaId: string | undefined;
  /** false cuando el método es Efectivo: no debe haber cuenta ni cargo bancario. */
  requiereCuenta: boolean;
  tipoCambioUsd: number | undefined;
  proveedorIdInicial?: string;
  setValue: UseFormSetValue<RegistrarAnticipoFormInput>;
  /** Se invoca al abrir con proveedor fijo, para reflejar el nombre en la UI. */
  onProveedorFijo: () => void;
}

interface Resultado {
  /** Cuentas bancarias compatibles con la moneda del anticipo. */
  cuentasDeMoneda: ReturnType<typeof useCuentasBancarias>["data"];
  /** Texto de ayuda sobre el origen del T/C sugerido. */
  tcHint: string | undefined;
}

export function useRegistrarAnticipoDefaults({
  open,
  moneda,
  fechaAnticipo,
  cuentaBancariaId,
  requiereCuenta,
  tipoCambioUsd,
  proveedorIdInicial,
  setValue,
  onProveedorFijo,
}: Params): Resultado {
  const { data: cuentas = [] } = useCuentasBancarias(true);
  // MNY P2.7: para un anticipo retroactivo se sugiere el DOF de ESA fecha, no
  // el más reciente (antes se persistía un T/C de otro día).
  const pedirTc = open && moneda !== "MXN" && Boolean(fechaAnticipo);
  const { data: tcDof } = useTcDofPorFecha(pedirTc ? fechaAnticipo ?? null : null, pedirTc, "fiscal");
  const tc = useMemo(
    () =>
      tcDof
        ? {
            usdMxn: tcDof.usdMxn,
            eurMxn: tcDof.eurMxn,
            esFallback: false,
            eurEsFallback: tcDof.eurMxn == null,
          }
        : null,
    [tcDof],
  );

  const cuentasCompatibles = useMemo(
    () => filtrarCuentasDeMoneda(cuentas, moneda),
    [cuentas, moneda],
  );

  // Al abrir con proveedor fijo, sincroniza el valor del formulario.
  useEffect(() => {
    if (!open || !proveedorIdInicial) return;
    setValue("proveedorId", proveedorIdInicial, SET_OPTS);
    onProveedorFijo();
  }, [open, proveedorIdInicial, setValue, onProveedorFijo]);

  // Precarga el T/C sugerido (nunca un fallback estimado, ver EF-04).
  // MNY P2.7: al cambiar la fecha se re-sugiere sólo si el valor actual venía de
  // una sugerencia previa; un T/C escrito a mano se conserva.
  const ultimoSugeridoRef = useRef<number | null>(null);

  // MNY P1.3: una tasa capturada a mano pertenece al par de esa moneda. Al
  // cambiar USD↔EUR (o a MXN) se invalida: antes se reciclaba la tasa de la
  // divisa anterior porque no era "automática" y el esquema sólo validaba que
  // fuera positiva. Con el campo vacío se re-sugiere el DOF de la nueva moneda
  // o el usuario captura la tasa correcta antes de registrar.
  const monedaAnteriorRef = useRef<MonedaAnticipo | null>(null);
  useEffect(() => {
    if (!open) {
      monedaAnteriorRef.current = null;
      return;
    }
    if (monedaAnteriorRef.current !== null && monedaAnteriorRef.current !== moneda) {
      ultimoSugeridoRef.current = null;
      setValue("tipoCambioUsd", undefined, SET_OPTS);
    }
    monedaAnteriorRef.current = moneda;
  }, [open, moneda, setValue]);

  useEffect(() => {
    if (!open) {
      ultimoSugeridoRef.current = null;
      return;
    }
    const sugerido = tcSugeridoParaMoneda(moneda, tc);
    const eraAutomatico = Number(tipoCambioUsd) === ultimoSugeridoRef.current;
    if (sugerido === null) {
      if (eraAutomatico) setValue("tipoCambioUsd", undefined, SET_OPTS);
      return;
    }
    if (debeSugerirTc(tipoCambioUsd, sugerido) || eraAutomatico) {
      ultimoSugeridoRef.current = sugerido;
      if (Number(tipoCambioUsd) !== sugerido) setValue("tipoCambioUsd", sugerido, SET_OPTS);
    }
  }, [open, moneda, tc, tipoCambioUsd, setValue]);

  // Preselecciona/limpia la cuenta bancaria según la moneda del anticipo.
  useEffect(() => {
    if (!open) return;
    const siguiente = resolverCuentaBancaria(cuentaBancariaId, cuentasCompatibles, requiereCuenta);
    if (siguiente !== null) setValue("cuentaBancariaId", siguiente, SET_OPTS);
  }, [open, cuentaBancariaId, cuentasCompatibles, requiereCuenta, setValue]);

  const tcManual =
    Number(tipoCambioUsd) > 0 && Number(tipoCambioUsd) !== ultimoSugeridoRef.current;
  const tcHint = !tcDof
    ? moneda !== "MXN" && fechaAnticipo
      ? `Sin tipo de cambio para el ${fechaAnticipo}. Captúralo a mano.`
      : undefined
    : tcManual
      ? `Tipo de cambio capturado por ti. La referencia del ${tcDof.fecha} es ${moneda === "EUR" ? tcDof.eurMxn ?? "—" : tcDof.usdMxn}.`
      : `Sugerido por el catálogo para el ${tcDof.fecha}. Puedes editarlo.`;

  return { cuentasDeMoneda: cuentasCompatibles, tcHint };
}
