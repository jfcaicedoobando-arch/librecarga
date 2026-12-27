import type { AccionBanco, Bandeja } from "../domain/evidencia";
import { AperturaBancaria } from "./ControlBanco";

export function ResumenApertura({ datos }: { datos: Bandeja }) {
  const sinDiferencia = datos.aperturas?.length && datos.aperturas.every(item =>
    item.auxiliar === item.banco && item.alCorte == null);
  const apertura = <AperturaBancaria datos={datos} />;
  if (!sinDiferencia) return apertura;
  return (
    <details className="text-body-sm">
      <summary className="cursor-pointer py-2 font-medium">Apertura sin diferencia · Ver saldos y fechas</summary>
      {apertura}
    </details>
  );
}

const avisosExito: Record<AccionBanco, string> = {
  clasificar: "Clasificación guardada.",
  confirmar: "Cruce bancario confirmado.",
  revertir: "Vínculo revertido.",
  traspasar: "Traspaso relacionado.",
  separar: "Traspaso separado.",
};

export function AvisosRevision({ desactualizado, isError, completada, error, errorDescarga }: {
  desactualizado: boolean; isError: boolean; completada?: AccionBanco; error?: string; errorDescarga: boolean;
}) {
  return (
    <>
      {desactualizado && <p role="alert" className="text-body-sm text-destructive">Cambió una propuesta. Selecciona de nuevo las coincidencias.</p>}
      {isError && <p role="alert" className="text-body-sm text-destructive">No se confirmó la operación. {error}</p>}
      {completada && <p role="status" className="text-body-sm text-success">{avisosExito[completada]}</p>}
      {errorDescarga && <p role="alert" className="text-body-sm text-destructive">No se pudo descargar el original.</p>}
    </>
  );
}
