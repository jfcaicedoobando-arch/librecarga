/**
 * Carta encomienda de liberación de contenedores (importación marítima).
 *
 * Reglas puras: qué plantilla aplica según la naviera, qué datos exige cada
 * una y cómo se formatean las variables. El texto legal vive en
 * `src/pdf/documents/CartaEncomiendaDocument.tsx`.
 */

export type NavieraCarta = "ONE" | "CMA_CGM" | "WAN_HAI" | "COSCO";

export const NAVIERA_CARTA_LABEL: Record<NavieraCarta, string> = {
  ONE: "ONE",
  CMA_CGM: "CMA CGM",
  WAN_HAI: "Wan Hai",
  COSCO: "COSCO",
};

export const MENSAJE_NAVIERA_SIN_PLANTILLA =
  "La naviera seleccionada aún no cuenta con plantilla configurada para Carta Encomienda.";

const POR_CODIGO: Record<string, NavieraCarta> = {
  ONEY: "ONE",
  CMDU: "CMA_CGM",
  WHLC: "WAN_HAI",
  COSU: "COSCO",
};

const POR_NOMBRE: ReadonlyArray<[RegExp, NavieraCarta]> = [
  [/\bone\b|ocean network express/i, "ONE"],
  [/\bcma\b/i, "CMA_CGM"],
  [/wan\s*hai/i, "WAN_HAI"],
  [/\bcosco\b/i, "COSCO"],
];

/** El código SCAC del catálogo manda; el nombre sólo se usa si no hay código. */
export function resolverNavieraCarta(
  codigo: string | null | undefined,
  nombre: string | null | undefined,
): NavieraCarta | null {
  const porCodigo = POR_CODIGO[(codigo ?? "").trim().toUpperCase()];
  if (porCodigo) return porCodigo;
  if ((codigo ?? "").trim()) return null;
  const texto = (nombre ?? "").trim();
  return POR_NOMBRE.find(([patron]) => patron.test(texto))?.[1] ?? null;
}

export function aplicaCartaEncomienda(modo: string | null | undefined, tipo: string | null | undefined): boolean {
  return modo === "Marítimo" && tipo === "Importación";
}

export interface DatosCartaEncomienda {
  navieraCodigo: string | null;
  navieraNombre: string | null;
  agenteAduanal: string | null;
  patente: string | null;
  buque: string | null;
  viaje: string | null;
  blMaster: string | null;
  contenedores: ReadonlyArray<string | null>;
  puertoOrigen: string | null;
  puertoDestino: string | null;
  /** Fecha `AAAA-MM-DD`. */
  eta: string | null;
  correoEjecutivo: string | null;
}

export type PestanaEmbarque = "Datos Generales" | "Datos de Ruta";

export interface FaltanteCarta {
  campo: string;
  pestana: PestanaEmbarque;
}

const limpio = (v: string | null | undefined) => (v ?? "").trim();

function numerosContenedor(datos: DatosCartaEncomienda): string[] {
  return datos.contenedores.map(limpio).filter(Boolean);
}

/** Datos que faltan para la plantilla de la naviera, en el orden del formulario. */
export function faltantesCartaEncomienda(naviera: NavieraCarta, datos: DatosCartaEncomienda): FaltanteCarta[] {
  const faltantes: FaltanteCarta[] = [];
  const exigir = (ok: boolean, campo: string, pestana: PestanaEmbarque) => {
    if (!ok) faltantes.push({ campo, pestana });
  };
  exigir(!!limpio(datos.agenteAduanal), "Agente Aduanal", "Datos Generales");
  exigir(/^\d{4}$/.test(limpio(datos.patente)), "Número de Patente", "Datos Generales");
  if (naviera !== "CMA_CGM") exigir(!!limpio(datos.puertoOrigen), "Puerto de origen", "Datos de Ruta");
  exigir(!!limpio(datos.puertoDestino), "Puerto de destino", "Datos de Ruta");
  exigir(!!limpio(datos.blMaster), "# BL Master", "Datos de Ruta");
  exigir(!!limpio(datos.buque), "Buque", "Datos de Ruta");
  exigir(!!limpio(datos.viaje), "Viaje", "Datos de Ruta");
  exigir(numerosContenedor(datos).length > 0, "Al menos un contenedor con número", "Datos de Ruta");
  if (naviera === "ONE" || naviera === "COSCO") {
    exigir(/^\d{4}-\d{2}-\d{2}$/.test(limpio(datos.eta)), "ETA (Fecha Llegada Estimada)", "Datos de Ruta");
  }
  if (naviera === "WAN_HAI") {
    exigir(/^\S+@\S+\.\S+$/.test(limpio(datos.correoEjecutivo)), "Correo del ejecutivo asignado", "Datos Generales");
  }
  return faltantes;
}

/** "Agente Aduanal (Datos Generales), Buque y Viaje (Datos de Ruta)". */
export function mensajeFaltantesCarta(naviera: NavieraCarta, faltantes: FaltanteCarta[]): string {
  const grupos = (["Datos Generales", "Datos de Ruta"] as const)
    .map((pestana) => {
      const campos = faltantes.filter((f) => f.pestana === pestana).map((f) => f.campo);
      if (campos.length === 0) return null;
      const lista = campos.length > 1
        ? `${campos.slice(0, -1).join(", ")} y ${campos[campos.length - 1]}`
        : campos[0];
      return `${lista} (${pestana})`;
    })
    .filter(Boolean);
  return `Faltan los siguientes datos para generar la Carta Encomienda de ${NAVIERA_CARTA_LABEL[naviera]}: ${grupos.join(", ")}.`;
}

const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function partes(fecha: string): { dia: string; mes: string; mesNum: string; anio: string } {
  const [anio, mesNum, dia] = fecha.split("-");
  return { dia, mesNum, anio, mes: MESES[Number(mesNum) - 1] ?? "" };
}

/** Fecha de emisión según la naviera (CMA CGM no la lleva). */
export function fechaEmisionCarta(naviera: NavieraCarta, hoy: string): string {
  const { dia, mes, mesNum, anio } = partes(hoy);
  if (naviera === "ONE") return `${dia} ${mes} de ${anio}`;
  if (naviera === "WAN_HAI") return `${dia} de ${mes} ${anio}`;
  if (naviera === "COSCO") return `${dia}/${mesNum}/${anio}`;
  return "";
}

/** ETA según la naviera (sólo ONE y COSCO la llevan). */
export function etaCarta(naviera: NavieraCarta, eta: string | null): string {
  if (!eta || (naviera !== "ONE" && naviera !== "COSCO")) return "";
  const { dia, mes, anio } = partes(eta);
  return naviera === "ONE" ? `${dia} ${mes.toUpperCase()} ${anio}` : `${dia} de ${mes}`;
}

export interface VariablesCarta {
  fechaEmision: string;
  agenteAduanal: string;
  patente: string;
  buque: string;
  viaje: string;
  blMaster: string;
  contenedores: string;
  puertoCarga: string;
  puertoDestino: string;
  eta: string;
  correoEjecutivo: string;
}

const mayus = (v: string | null | undefined) => limpio(v).toLocaleUpperCase("es-MX");

export function variablesCartaEncomienda(
  naviera: NavieraCarta,
  datos: DatosCartaEncomienda,
  hoy: string,
): VariablesCarta {
  return {
    fechaEmision: fechaEmisionCarta(naviera, hoy),
    agenteAduanal: mayus(datos.agenteAduanal),
    patente: limpio(datos.patente),
    buque: mayus(datos.buque),
    viaje: mayus(datos.viaje),
    blMaster: limpio(datos.blMaster),
    contenedores: numerosContenedor(datos).map((n) => n.toUpperCase()).join(", "),
    puertoCarga: mayus(datos.puertoOrigen),
    puertoDestino: mayus(datos.puertoDestino),
    eta: etaCarta(naviera, datos.eta),
    correoEjecutivo: limpio(datos.correoEjecutivo).toLowerCase(),
  };
}

/** `CARTA_ENCOMIENDA_COSCO_COSU6480752250.pdf`. */
export function nombreArchivoCarta(naviera: NavieraCarta, blMaster: string): string {
  const bl = limpio(blMaster).replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_+|_+$/g, "") || "SIN_BL";
  return `CARTA_ENCOMIENDA_${naviera}_${bl}.pdf`;
}
