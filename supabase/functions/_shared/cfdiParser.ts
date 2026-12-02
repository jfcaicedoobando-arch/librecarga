// Parser puro para CFDI 4.0. Extrae atributos clave del XML sin AI.
// Se usa regex defensiva — XML CFDI es plano y predecible, y evitamos
// dependencias DOM en Deno. NO ejecuta DOCTYPE/entities (no hay superficie XXE).

/**
 * P2-IVA — Desglose de un traslado tal como viene en el XML del proveedor.
 * Se conserva SIN interpretarlo: sirve para revisar el tratamiento fiscal del
 * proveedor (base, factor, tasa/cuota) en vez de ver sólo el importe.
 */
export interface CfdiTrasladoLinea {
  /** Clave SAT del impuesto: 002 = IVA, 003 = IEPS. */
  impuesto: string;
  base: number;
  /** "Tasa", "Cuota" o "Exento" tal como lo declaró el emisor. */
  tipo_factor: string;
  /** `null` cuando el emisor no lo declara (típico en factor "Exento"). */
  tasa_o_cuota: number | null;
  importe: number;
}

export interface CfdiConcepto {
  descripcion: string;
  cantidad: number;
  clave_unidad: string;
  importe: number;
  iva: number;
  ieps: number;
  /** ObjetoImp del CFDI 4.0 ("01" = no objeto, "02" = sí objeto). "" si falta. */
  objeto_imp: string;
  /** Traslados de la línea, sin alterar importes ni totales. */
  traslados: CfdiTrasladoLinea[];
}


export interface CfdiParsed {
  uuid: string;
  serie: string;
  folio: string;
  fecha: string;            // ISO YYYY-MM-DD
  moneda: string;           // MXN / USD / EUR
  tipo_cambio: number | null;  // FIX-11: null cuando la moneda es USD/EUR y el CFDI no trae TC válido.
  subtotal: number;
  total: number;
  iva_trasladado: number;
  ieps_trasladado: number;  // Clave SAT 003 — aplica en fletes, maniobras, etc.
  retenciones: number;
  tipo_comprobante: string; // I=Ingreso, E=Egreso, T=Traslado, N=Nómina, P=Pago
  emisor: { rfc: string; nombre: string; regimen: string };
  receptor: { rfc: string; nombre: string };
  conceptos: CfdiConcepto[];
  relacionados?: string[];
}

const ATTR = (name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");

function decodeCodePoint(rawMatch: string, cp: number): string {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return rawMatch;
  }
  return String.fromCodePoint(cp);
}

/**
 * v13.320.62 — Decodifica entidades XML en valores de atributo.
 *
 * Bug real: un RFC como `AL&0807074L5` viaja en el CFDI como
 * `Rfc="AL&amp;0807074L5"`. Antes guardábamos el literal `AL&amp;0807074L5`,
 * lo que rompía la consulta de estatus al SAT (devolvía "Error").
 * Aplica a RFC, Nombre, Descripcion, Serie, Folio y cualquier texto.
 */
export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => decodeCodePoint(m, parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => decodeCodePoint(m, parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    // `&amp;` va al final para no re-decodificar secuencias generadas arriba.
    .replace(/&amp;/g, "&");
}

function attr(tag: string, name: string): string {
  const m = tag.match(ATTR(name));
  return m ? decodeXmlEntities(m[1] ?? m[2] ?? "").trim() : "";
}

/**
 * FIX-R2-28: antes silenciaba valores no numéricos devolviendo 0, lo que
 * ocultaba XML corruptos. Ahora sólo el string vacío se trata como "atributo
 * ausente"; cualquier otro valor no parseable lanza para dejar rastro.
 * TODO: migrar el parser regex a un parser DOM real (deno-dom) para robustez.
 */
function num(s: string): number {
  if (s === "" || s == null) return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) {
    throw new Error(`LC_XML_NUMERO_INVALIDO: valor no numérico "${s}"`);
  }
  return n;
}


function findTag(xml: string, localName: string): string | null {
  // Acepta prefijo (cfdi:, tfd:) o sin prefijo; respeta `>` dentro de atributos comillados.
  const re = new RegExp(`<(?:[A-Za-z0-9]+:)?${localName}\\b(?:"[^"]*"|'[^']*'|[^>])*/?>`, "i");
  const m = xml.match(re);
  return m ? m[0] : null;
}

function findAllTags(xml: string, localName: string): string[] {
  const re = new RegExp(`<(?:[A-Za-z0-9]+:)?${localName}\\b(?:"[^"]*"|'[^']*'|[^>])*/?>`, "gi");
  return xml.match(re) ?? [];
}

function sanitizeCfdiXml(xml: string): string {
  return xml
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "")
    .replace(/<(?:[A-Za-z0-9]+:)?Addenda\b[\s\S]*?<\/(?:[A-Za-z0-9]+:)?Addenda\s*>/gi, "")
    .replace(/<(?:[A-Za-z0-9]+:)?Addenda\b(?:"[^"]*"|'[^']*'|[^>])*\/>/gi, "");
}

/**
 * Suma IVA (002) e IEPS (003) recorriendo los `<Traslado>` del XML.
 * Estrategia por orden de preferencia (para no duplicar):
 *   1. Traslados del bloque raíz `<Impuestos><Traslados>...` (fuente de verdad
 *      cuando existen — SAT lo emite así en CFDI 4.0 con desglose).
 *   2. Suma de Traslados por concepto (cuando el raíz es self-closing o falta).
 *   3. Fallback al atributo `TotalImpuestosTrasladados` del raíz (sólo como IVA,
 *      no permite distinguir IEPS — se pierde el desglose pero no la magnitud).
 */
function extractImpuestos(xml: string): { iva: number; ieps: number; retenciones: number } {
  let totRet = 0;
  const allImp = findAllTags(xml, "Impuestos");
  const rootImp = allImp.find(
    (t) => /TotalImpuestosTrasladados|TotalImpuestosRetenidos/i.test(t),
  );

  // 1) Intentar traslados del bloque raíz (si es no self-closing y tiene Traslados).
  const trasladosRoot = rootImp ? extractTrasladosDe(xml, rootImp) : [];
  let iva = 0;
  let ieps = 0;
  if (trasladosRoot.length > 0) {
    for (const t of trasladosRoot) {
      const impCode = attr(t, "Impuesto");
      const importe = num(attr(t, "Importe"));
      if (impCode === "002") iva += importe;
      else if (impCode === "003") ieps += importe;
    }
  } else {
    // 2) Sumar traslados por concepto.
    for (const c of findConceptoBlocks(xml)) {
      const imp = extractImpuestosConcepto(c);
      iva += imp.iva;
      ieps += imp.ieps;
    }
    // 3) Fallback: si tampoco hay traslados por concepto, usar total del raíz como IVA.
    if (iva === 0 && ieps === 0 && rootImp) {
      iva = num(attr(rootImp, "TotalImpuestosTrasladados"));
    }
  }

  // Retenciones: preferir total del raíz si existe.
  if (rootImp) {
    totRet = num(attr(rootImp, "TotalImpuestosRetenidos"));
  } else {
    for (const r of findAllTags(xml, "Retencion")) {
      totRet += num(attr(r, "Importe"));
    }
  }

  return { iva, ieps, retenciones: totRet };
}

/**
 * Aísla los <Traslado> que cuelgan del <Impuestos> raíz (no los de Concepto).
 * Devuelve [] si el tag raíz es self-closing o no tiene bloque de Traslados.
 */
function extractTrasladosDe(xml: string, rootImpTag: string): string[] {
  // Si es self-closing no tiene hijos.
  if (/\/>\s*$/.test(rootImpTag)) return [];
  const idx = xml.indexOf(rootImpTag);
  if (idx < 0) return [];
  const closeRe = /<\/(?:[A-Za-z0-9]+:)?Impuestos\s*>/i;
  const rest = xml.slice(idx + rootImpTag.length);
  const closeMatch = rest.match(closeRe);
  if (!closeMatch || closeMatch.index === undefined) return [];
  const bloque = rest.slice(0, closeMatch.index);
  return findAllTags(bloque, "Traslado");
}

/** Extrae IVA/IEPS trasladados de un <Concepto> individual. */
function extractImpuestosConcepto(conceptoBlock: string): { iva: number; ieps: number } {
  let iva = 0;
  let ieps = 0;
  for (const t of findAllTags(conceptoBlock, "Traslado")) {
    const impCode = attr(t, "Impuesto");
    const importe = num(attr(t, "Importe"));
    if (impCode === "002") iva += importe;
    else if (impCode === "003") ieps += importe;
  }
  return { iva, ieps };
}

/**
 * P2-IVA — Desglose por línea (base, factor, tasa/cuota, importe) sin tocar
 * los importes ya calculados. Sólo se preserva lo que el emisor declaró.
 */
function extractTrasladosLinea(conceptoBlock: string): CfdiTrasladoLinea[] {
  return findAllTags(conceptoBlock, "Traslado").map((t) => {
    const tasaRaw = attr(t, "TasaOCuota");
    return {
      impuesto: attr(t, "Impuesto"),
      base: num(attr(t, "Base")),
      tipo_factor: attr(t, "TipoFactor"),
      tasa_o_cuota: tasaRaw === "" ? null : num(tasaRaw),
      importe: num(attr(t, "Importe")),
    };
  });
}


/** Encuentra bloques completos <Concepto>...</Concepto> preservando su contenido. */
function findConceptoBlocks(xml: string): string[] {
  const re = /<(?:[A-Za-z0-9]+:)?Concepto\b(?:"[^"]*"|'[^']*'|[^>])*?(?:\/>|>[\s\S]*?<\/(?:[A-Za-z0-9]+:)?Concepto\s*>)/gi;
  return xml.match(re) ?? [];
}

function parseConceptoBlock(c: string): CfdiConcepto {
  const imp = extractImpuestosConcepto(c);
  const cantidadRaw = num(attr(c, "Cantidad"));
  const cantidad = cantidadRaw > 0 ? cantidadRaw : 1;
  const importeLinea = num(attr(c, "Importe"));
  const valorUnitario = num(attr(c, "ValorUnitario"));
  const unitario = valorUnitario > 0
    ? valorUnitario
    : (cantidad > 0 ? importeLinea / cantidad : importeLinea);
  return {
    descripcion: attr(c, "Descripcion"),
    cantidad,
    clave_unidad: attr(c, "ClaveUnidad"),
    importe: Math.round(unitario * 1e6) / 1e6,
    iva: imp.iva,
    ieps: imp.ieps,
    objeto_imp: attr(c, "ObjetoImp"),
    traslados: extractTrasladosLinea(c),
  };
}

function parseTipoCambioCfdi(comprobante: string, monedaCfdi: string): number | null {
  if (monedaCfdi === "MXN") return 1;
  const tcRaw = num(attr(comprobante, "TipoCambio"));
  return Number.isFinite(tcRaw) && tcRaw > 0 ? tcRaw : null;
}

export function parseCfdi(xml: string): CfdiParsed {
  if (!xml || !xml.includes("Comprobante")) {
    throw new Error("XML no es un CFDI válido");
  }
  // Rechazar DOCTYPE para mitigar cualquier intento XXE aunque no usemos DOM.
  if (/<!DOCTYPE/i.test(xml)) {
    throw new Error("XML con DOCTYPE no permitido");
  }
  const cleanXml = sanitizeCfdiXml(xml);

  const comprobantes = findAllTags(cleanXml, "Comprobante");
  if (comprobantes.length === 0) throw new Error("Falta elemento Comprobante");
  if (comprobantes.length > 1) throw new Error("XML contiene múltiples Comprobante");
  const comprobante = comprobantes[0];

  const version = attr(comprobante, "Version");
  if (!version.startsWith("4.")) {
    throw new Error(`Solo se acepta CFDI 4.0 (recibido: ${version || "desconocido"})`);
  }

  const tfds = findAllTags(cleanXml, "TimbreFiscalDigital");
  if (tfds.length > 1) throw new Error("XML contiene múltiples TimbreFiscalDigital");
  const tfd = tfds[0] ?? null;
  const uuid = tfd ? attr(tfd, "UUID") : "";
  if (!uuid) throw new Error("CFDI sin timbre fiscal (UUID)");

  const emisor = findTag(cleanXml, "Emisor") ?? "";
  const receptor = findTag(cleanXml, "Receptor") ?? "";
  const { iva, ieps, retenciones } = extractImpuestos(cleanXml);
  const conceptos: CfdiConcepto[] = findConceptoBlocks(cleanXml).slice(0, 200).map(parseConceptoBlock);
  const monedaCfdi = attr(comprobante, "Moneda") || "MXN";

  return {
    uuid,
    serie: attr(comprobante, "Serie"),
    folio: attr(comprobante, "Folio"),
    fecha: attr(comprobante, "Fecha").slice(0, 10),
    moneda: monedaCfdi,
    tipo_cambio: parseTipoCambioCfdi(comprobante, monedaCfdi),
    subtotal: num(attr(comprobante, "SubTotal")),
    total: num(attr(comprobante, "Total")),
    iva_trasladado: iva,
    ieps_trasladado: ieps,
    retenciones,
    tipo_comprobante: attr(comprobante, "TipoDeComprobante") || "I",
    emisor: {
      rfc: attr(emisor, "Rfc"),
      nombre: attr(emisor, "Nombre"),
      regimen: attr(emisor, "RegimenFiscal"),
    },
    receptor: {
      rfc: attr(receptor, "Rfc"),
      nombre: attr(receptor, "Nombre"),
    },
    conceptos,
    relacionados: findAllTags(cleanXml, "CfdiRelacionado").map((tag) => attr(tag, "UUID")).filter(Boolean),
  };
}
