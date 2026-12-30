import { expect, it } from "vitest";
import type { VistaRep } from "../../../services/sustitucionRep";
import { autorizacion } from "../presentacionSustitucionRep";

const original = "ABCDEF12-3456-4567-89AB-000000000001";
const sustituto = "ABCDEF12-3456-4567-89AB-000000000002";
const sat = { original, fuente: "SAT", estado: "Vigente", cancelabilidad: "No cancelable",
  estatusCancelacion: null, consultadoEl: "2026-12-29T18:03:00Z" } as const;
const fiscal = { tipoCambioAnterior: 1, tipoCambio: 17, fuente: "DOF", fecha: "2026-08-20", ivaAnterior: 0,
  iva: 0, totalMxnAnterior: 100, totalMxn: 1700, ivaMxn: 0, conciliado: true, diferencias: ["tipoCambio"], grupos: [] };
const emitido: VistaRep = { original, sustituto, factura: "factura", revision: "r1", vigenciaSat: sat,
  fecha: fiscal.fecha, parcialidad: 1, moneda: "USD", divisa: "USD", recibido: 100, aplicado: 100,
  saldo: 0, equivalencia: 1, anterior: 100, fase: "emitido", fiscal, cancelacionPorSustitucion: true };

it("la señal del servidor sólo aplica a la sustitución verificada en la consulta actual", () => {
  const permisos = (cambio: Partial<VistaRep>) => autorizacion({ vista: { ...emitido, ...cambio }, error: "", editar: false });
  expect(permisos({})).toEqual({ emitir: false, cancelar: true });
  const conflictos: Partial<VistaRep>[] = [
    { cancelacionPorSustitucion: undefined }, { cancelacionPorSustitucion: false },
    { fase: "preparada", sustituto: null }, { fase: "cancelando" }, { fase: "rechazada" },
    { sustituto: original.toLowerCase() }, { sustituto: null }, { sustituto: "incorrecto" },
    { original: "INVALIDO", vigenciaSat: { ...sat, original: "INVALIDO" } }, { fiscal: { ...fiscal, conciliado: false } },
    { vigenciaSat: undefined }, { vigenciaSat: { ...sat, original: sustituto } },
    { vigenciaSat: { ...sat, consultadoEl: null } }, { vigenciaSat: { ...sat, estado: "Cancelado" } },
    { vigenciaSat: { ...sat, cancelabilidad: null } }, { vigenciaSat: { ...sat, estatusCancelacion: "En proceso" } },
    { vigenciaSat: { ...sat, estatusCancelacion: "Solicitud rechazada" } },
  ];
  for (const cambio of conflictos) {
    expect(permisos(cambio), JSON.stringify(cambio)).toEqual({ emitir: false, cancelar: false });
  }
});
