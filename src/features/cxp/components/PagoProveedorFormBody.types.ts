/**
 * Props de `PagoProveedorFormBody`, extraídas para mantener el componente
 * bajo el límite de 200 líneas (Power of 10).
 */
import type { FacturaCxP } from "@/features/cxp/services";
import type { Moneda } from "@/types/db";
import type { CuentaBancaria } from "@/features/tesoreria";
import type { ImpactoPago } from "@/features/cxp/services/pagoImpactoPreview";
import type { ResultadoValidacionPago } from "@/features/cxp/services/pagoProveedorValidaciones";

export type { Moneda };

export interface PagoProveedorFormBodyProps {
  factura: FacturaCxP | null;
  fecha: string;
  setFecha: (v: string) => void;
  onFechaInvalidChange?: (invalid: boolean) => void;
  metodo: string;
  setMetodo: (v: string) => void;
  metodosDisponibles: readonly string[];
  monto: string;
  setMonto: (v: string) => void;
  moneda: Moneda;
  setMoneda: (v: Moneda) => void;
  tc: string;
  setTc: (v: string) => void;
  showTc: boolean;
  saldoRestante: number;
  excede: boolean;
  esUsdPagadoEnMxn: boolean;
  /** MNY: el par de monedas soporta diferencia cambiaria (sólo USD/MXN). */
  soportaDiferenciaCambiaria: boolean;

  diffMxn: string;
  setDiffMxn: (v: string) => void;
  referencia: string;
  setReferencia: (v: string) => void;
  notas: string;
  setNotas: (v: string) => void;
  montoEnMonedaFactura: number;
  bloqueadoPorTc: boolean;
  /** R6-N1: cuenta bancaria de donde sale el pago. */
  cuentas: CuentaBancaria[];
  cuentasCargando: boolean;
  cuentasError: boolean;
  reintentarCuentas: () => void;
  cuentaId: string;
  setCuentaId: (v: string) => void;
  requiereCuenta: boolean;
  cuentaSeleccionada?: CuentaBancaria | null;
  saldoCuentaSeleccionada?: number | null;
  sobregiro?: boolean;
  /** Resultado de las validaciones y avisos del pago. */
  validacion: ResultadoValidacionPago;
  /** Vista previa del impacto del pago (factura, proveedor y banco). */
  impacto: ImpactoPago | null;
  cargandoSaldoProveedor?: boolean;
  /** TC DOF vigente en la fecha de pago (fuente oficial del TC del pago). */
  tcDof?: { usdMxn: number; fecha: string; exacto: boolean } | null;
  cargandoTcDof?: boolean;
  aplicarTcDof?: () => void;
}

