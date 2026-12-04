import { useFormContext, useWatch } from "react-hook-form";
import type { CotizacionFormValues, LclFleteManual } from "@/features/cotizacion/types";
import type { DimensionAerea, DimensionLCL } from "@/features/cotizacion/types/core";
import { esIncotermSinFleteVenta } from "@/features/cotizacion/utils/incotermRules";
import { rutaTerrestreSchema } from "@/features/cotizacion/domain/schemas/wizardPasos";

export interface Paso1SectionStatus {
  cliente: boolean;
  operacion: boolean;
  ruta: boolean;
  mercancia: boolean;
  /** Solo aplica a marítimo. Para otros modos siempre true (no aplica). */
  tarifa: boolean;
  /** Solo aplica a marítimo (validez + ruta texto). Otros modos: true. */
  condiciones: boolean;
  cierre: boolean;
}

/**
 * Calcula qué secciones del Paso 1 del wizard de cotización ya tienen
 * sus campos requeridos cubiertos. Sirve para mostrar el check verde
 * por sección sin agregar nuevos validadores de Zod.
 */
export function usePaso1SectionStatus(): Paso1SectionStatus {
  const { control } = useFormContext<CotizacionFormValues>();

  const v = useWatch({
    control,
    name: [
      "clienteId", "esProspecto", "prospectoEmpresa", "oportunidadId", "leadId",
      "modo", "tipo", "incoterm",
      "origen", "destino",
      "tipoCarga", "pesoKg", "piezas", "descripcionMercancia",
      "tipoEmbarque", "tipoContenedor",
      "dimensionesAereas", "dimensionesLCL",
      "tarifaId",
      "rutaTexto", "validezPropuesta",
      "numContenedores",
      "lclFleteManual",
      "modalidadEquipo", "puntoIntermedio",
    ],
  });

  const [
    clienteId, esProspecto, prospectoEmpresa, oportunidadId, leadId,
    modo, tipo, incoterm,
    origen, destino,
    tipoCarga, pesoKg, piezas, descripcionMercancia,
    tipoEmbarque, tipoContenedor,
    dimensionesAereas, dimensionesLCL,
    tarifaId,
    rutaTexto, validezPropuesta,
    numContenedores,
    lclFleteManual,
    modalidadEquipo, puntoIntermedio,
  ] = v as [
    string, boolean, string, string, string,
    string, string, string,
    string, string,
    string, number, number, string,
    string, string,
    DimensionAerea[] | undefined, DimensionLCL[] | undefined,
    string | null,
    string, Date | undefined,
    number,
    LclFleteManual | undefined,
    string | null | undefined, string | null | undefined,
  ];

  const modoLower = (modo || "").toLowerCase();
  const esMaritimo = modoLower.startsWith("mar");
  const esAereo = modoLower.startsWith("aér") || modoLower.startsWith("aer");
  const esLcl = esMaritimo && tipoEmbarque === "LCL";
  // CIF/CFR/CIP/DAP/DDP marítimo: no se vincula tarifa ni hay condiciones
  // comerciales propias (las pone el shipper origen). No bloquear el paso.
  const sinFleteVenta = esIncotermSinFleteVenta(incoterm, modo);

  return {
    cliente: clienteOk(esProspecto, prospectoEmpresa, clienteId, oportunidadId, leadId),
    operacion: !!modo && !!tipo && !!incoterm && rutaTerrestreSchema.safeParse({ modo, modalidadEquipo, puntoIntermedio }).success,
    ruta: !!origen?.trim() && !!destino?.trim(),
    mercancia: mercanciaOk({
      tipoCarga, pesoKg, piezas, descripcionMercancia,
      esMaritimo, esAereo,
      tipoEmbarque, tipoContenedor, numContenedores,
      dimensionesAereas, dimensionesLCL,
    }),
    // v13.299.0: LCL — la sección "Tarifa/Flete" ya no exige tarifa vinculada.
    // Basta con vincularla O capturar manualmente (consolidador + tarifa W/M).
    tarifa: tarifaOk({ esMaritimo, esLcl, sinFleteVenta, tarifaId, lclFleteManual }),
    condiciones: sinFleteVenta ? true : condicionesOk(esMaritimo, rutaTexto, validezPropuesta),
    // BL-COT-04: el número de contenedores sólo aplica a Marítimo FCL. Sin modo
    // elegido aún no está completa (evita iniciar el Paso 1 en "1 de 5").
    cierre: !modo ? false : (esMaritimo && !esLcl ? (numContenedores ?? 0) >= 1 : true),

  };
}

interface TarifaArgs {
  esMaritimo: boolean;
  esLcl: boolean;
  sinFleteVenta: boolean;
  tarifaId: string | null;
  lclFleteManual: LclFleteManual | undefined;
}

function tarifaOk(a: TarifaArgs): boolean {
  if (!a.esMaritimo || a.sinFleteVenta) return true;
  if (a.tarifaId) return true;
  // LCL sin tarifa: requiere captura manual mínima (tarifa W/M > 0 y consolidador).
  if (a.esLcl) {
    const m = a.lclFleteManual;
    return !!m && (Number(m.tarifaWM) || 0) > 0 && !!m.consolidadorId;
  }
  return false;
}

/**
 * P0: un prospecto sólo está completo con vínculo CRM real (lead u
 * oportunidad). Antes el check verde se encendía con sólo el nombre.
 */
function clienteOk(
  esProspecto: boolean,
  prospectoEmpresa: string,
  clienteId: string,
  oportunidadId: string,
  leadId: string,
): boolean {
  if (!esProspecto) return !!clienteId;
  return !!prospectoEmpresa?.trim() && (!!oportunidadId || !!leadId);
}

interface MercanciaArgs {
  tipoCarga: string;
  pesoKg: number;
  piezas: number;
  /** P2-8: `datosGeneralesSchema` la exige; el check verde también. */
  descripcionMercancia: string;
  esMaritimo: boolean;
  esAereo: boolean;
  tipoEmbarque: string;
  tipoContenedor: string;
  numContenedores: number;
  dimensionesAereas: DimensionAerea[] | undefined;
  dimensionesLCL: DimensionLCL[] | undefined;
}

type DimensionConPiezas = { piezas?: number; alto_cm?: number; largo_cm?: number; ancho_cm?: number };

/** Fila con piezas y (medida directa > 0 o las tres dimensiones > 0). */
function filaValida(d: DimensionConPiezas, medida: number | undefined): boolean {
  if ((d.piezas ?? 0) <= 0) return false;
  return (medida ?? 0) > 0 || ((d.alto_cm ?? 0) > 0 && (d.largo_cm ?? 0) > 0 && (d.ancho_cm ?? 0) > 0);
}

function mercanciaMaritimaOk(a: MercanciaArgs): boolean {
  // Marítimo FCL: se define por contenedor(es).
  if (a.tipoEmbarque === "FCL") return !!a.tipoContenedor && (a.numContenedores ?? 0) >= 1;
  // Marítimo LCL: al menos una fila con piezas y dimensiones/volumen válidos.
  if (a.tipoEmbarque === "LCL") return (a.dimensionesLCL ?? []).some((d) => filaValida(d, d.volumen_m3));
  // P2-7: marítimo sin FCL/LCL elegido no puede estar completo.
  return false;
}

function mercanciaOk(a: MercanciaArgs): boolean {
  if (!a.tipoCarga || !a.descripcionMercancia?.trim()) return false;
  if (a.esMaritimo) return mercanciaMaritimaOk(a);
  // Aéreo: al menos una fila con piezas y peso volumétrico/dimensiones válidas.
  if (a.esAereo) return (a.dimensionesAereas ?? []).some((d) => filaValida(d, d.peso_volumetrico_kg));
  // Terrestre / default: campos planos.
  return (a.pesoKg ?? 0) > 0 || (a.piezas ?? 0) > 0;
}

function condicionesOk(esMaritimo: boolean, rutaTexto: string, validezPropuesta: Date | undefined): boolean {
  if (!esMaritimo) return true;
  return !!rutaTexto?.trim() && !!validezPropuesta;
}
