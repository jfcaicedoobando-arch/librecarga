import { salidaAg19 } from "./ag19.ts";
import { escalares, lecturaProveedor, select } from "./campos.ts";
import { salidaTraspaso } from "./traspaso.ts";
import { salidaConsolidacion } from "./consolidacion.ts";
import { detalle, envios, facturas } from "./paridad.ts";
import { conAgrupado, conReintegro } from "./repEnBanco.ts";
import { salidaApuntes } from "./individuales.ts";
type Data = Record<string, unknown>;

const proposalFields = [
  "expedienteOrigen", "expedienteDestino", "folioInterno", "folioProveedor", "importeBanco",
  "factura", "entrante", "origen", "costo", "expediente", "proveedor", "embarque", "pendienteBanco", "remanenteBanco",
  "empresa",
  "accion",
  "cuenta",
  "banco",
  "ultimos",
  "fecha",
  "linea",
  "importe",
  "moneda",
  "destino",
  "documento",
  "forma",
  "metodo",
  "tipoCambio",
  "saldo",
  "saldoFinal",
  "cartera",
  "carteraFinal",
  "versionCuenta",
  "versionDocumento",
  "revision",
  "historica",
  "cierre",
  "naturaleza", "naturalezaPropuesta", "soportePropuesto",
  "soporte",
  "aplicaciones",
  "statementId",
  "modo",
  "remanenteRemesa",
  "requiereAviso", "avisoId", "estadoAviso", "versionAviso",
];

// Sólo los campos escalares del contrato pueden cruzar el límite. Filtrar
// también el desglose y los apuntes descartados, tanto con clave como OAuth.
function partidaSegura(value: unknown) {
  const item = escalares(value, [
    "linea", "movimiento", "fecha", "fechaMovimiento", "importe", "importeBanco", "remanenteBanco",
    "remanenteAuxiliar", "version", "versionLinea", "versionSaldo", "disponible", "estadoConciliacion",
    "tipoRegistro", "elegible", "motivoElegibilidad", "referenciaCoincide", "cliente", "documentosTruncados",
    "cobros", "coincideCobro", "ajusteElegible", "estadoReferencia",
    "requiereAviso", "avisoId", "estadoAviso", "versionAviso",
  ]);
  const { documentos } = select(value, ["documentos"]);
  if (Array.isArray(documentos)) item.documentos = documentos.map(d =>
    escalares(d, ["factura", "pago", "folio", "folioRep", "estadoRep", "monto", "tipo", "interno", "expediente", "proveedor"]));
  return conAgrupado(value, item);
}

function opciones(value: unknown) {
  const apunte = (v: unknown) => conReintegro(v, partidaSegura(v));
  const out = escalares(value, ["linea", "statementId", "version", "fecha", "pendiente", "incompleta", "consultaProveedor"]);
  const { individuales, grupos, aclaraciones } = select(value, ["individuales", "grupos", "aclaraciones"]);
  if (Array.isArray(individuales)) out.individuales = individuales.map(apunte);
  if (Array.isArray(aclaraciones)) out.aclaraciones = aclaraciones.map(apunte);
  if (Array.isArray(grupos)) out.grupos = grupos.map(g => {
    const group = escalares(g, ["requiereAviso", "avisoId", "estadoAviso", "versionAviso", "soloErp"]);
    const { partidas } = select(g, ["partidas"]);
    if (Array.isArray(partidas)) group.partidas = partidas.map(apunte);
    return group;
  });
  return out;
}

function lecturaEspecial(name: unknown, data: Data) {
  if (name === "lc_preparar_apuntes_extracto" ||
    (name === "lc_estado" && select(data.resumen, ["accion"]).accion === "apuntes_extracto")) {
    return salidaApuntes(data);
  }
  if (name === "lc_preparar_clasificacion" || name === "lc_preparar_vinculos_individuales" ||
    (name === "lc_estado" && ["clasificar", "vinculos_individuales"].includes(String(select(data.resumen, ["accion"]).accion)))) {
    return propuestaSegura(data);
  }
  return salidaAg19(name, data) ?? salidaConsolidacion(name, data) ?? salidaTraspaso(name, data) ?? lecturaProveedor(name, data);
}

export function salidaHerramienta(name: unknown, data: Data, oauth: boolean): Data {
  const lectura = lecturaEspecial(name, data);
  if (lectura) return lectura;
  if (["lc_preparar_reasignacion_factura", "lc_preparar_factura_proveedor", "lc_preparar_pago_historico", "lc_estado"].includes(String(name)) &&
    ["reasignar", "pago_historico", "factura_proveedor"].includes(String(select(data.resumen, ["accion"]).accion))) {
    const result = propuestaSegura(data);
    delete (result.resumen as Data).soporte;
    return result;
  }
  if (name === "lc_revisar_remesa_proveedor") {
    const out = escalares(data, ["cuenta", "statementId", "version", "linea", "desde", "fecha", "moneda", "importeBanco",
      "pendiente", "incompleta", "enRevision", "sumaCandidatos", "diferencia"]);
    out.partidas = Array.isArray(data.partidas) ? data.partidas.map(partidaSegura) : [];
    return out;
  }
  if (oauth || ["lc_consultar_banco", "lc_detalle_operativo", "lc_estado_envios"].includes(String(name)))
    return oauthToolOutput(name, data);
  if (name === "lc_buscar_factura") return facturas.parse(data);
  if (name === "lc_revisar_lote_cobros" && "ajustes" in data)
    return { ...data, ajustes: ajustesSeguros(data.ajustes) };
  // La propuesta anterior con clave conserva su forma. Las propuestas con
  // expediente usan siempre la misma lista permitida de campos que OAuth.
  if ((name === "lc_preparar" || name === "lc_preparar_vinculos" || name === "lc_estado") &&
    "requiereAviso" in select(data.resumen, ["requiereAviso"])) return propuestaSegura(data);
  return data;
}

function conOpciones(data: Data) {
  return "posibilidades" in data ? { ...data, posibilidades: opciones(data.posibilidades) } : data;
}

// La salida OAuth conserva los identificadores, importes y estados para conciliar.
// Las referencias y notas completas quedan disponibles en la revisión dentro del ERP.
export function oauthToolOutput(name: unknown, data: Data): Data {
  switch (name) {
    case "lc_estado_envios":
      return envios(data);
    case "lc_detalle_operativo":
      return detalle.parse(conOpciones(data));
    case "lc_consultar_banco":
      return {
        ...select(data, ["pagina", "siguientePagina", "moneda", "cuenta"]),
        ...("posibilidades" in data && { posibilidades: opciones(data.posibilidades) }),
        meses: Array.isArray(data.meses)
          ? data.meses.map((month) => select(month, ["mes", "filas", "abonos", "cargos"]))
          : [],
        filas: Array.isArray(data.filas)
          ? data.filas.map((row) => {
              const line = select(row, [
                "id",
                "fecha",
                "importe",
                "aclaracion",
                "vinculado",
                "coincidencias",
                "importeDecimal",
                "estado",
                "pendiente",
                "aplicaciones",
                "vigentes",
                "historialTruncado",
              ]);
              if (Array.isArray(line.coincidencias)) {
                line.coincidencias = line.coincidencias.map(match => conAgrupado(match, select(match, ["id", "rep"])));
              }
              return conReintegro(row, conAgrupado(row, line));
            })
          : [],
      };
    case "lc_buscar_factura":
      return {
        ...select(data, ["pagina", "total", "ambiguo", "truncado", "siguientePagina", "siguientePaso"]),
        documentos: (facturas.parse(data).documentos ?? []).map((document) =>
              select(document, [
                "accion",
                "id",
                "folio",
                "fecha",
                "estado",
                "moneda",
                "saldo",
                "folioInterno",
                "folioProveedor",
                "uuid",
                "metodo",
                "estadoSat",
                "verificadoEl",
                "fuenteSat",
                "pago",
                "fechaPago",
                "importePago",
                "monedaPago",
                "paridadPuente",
                "conciliado",
                "repActual",
                "folioRep",
                "estadoRep",
                "original",
                "folioOriginal",
                "sustituto",
                "folioSustituto",
                "fase",
                "timbrado",
                "solicitado",
                "cerrado",
                "acuseArchivado",
                "fuenteRep",
                "verificadoRepEl",
                "sustituyeA",
                "sustituidaPor",
                "terceroId", "aprobacion", "liquidacion", "expediente", "embarque", "tienePDF", "proveedor",
                "total",
                "saldoDecimal",
                "origen",
                "consultarMetodoEnBoveda",
              ]),
            ),
      };
    case "lc_revisar_lote_cobros":
      return detalleLote(data);
    case "lc_preparar_clasificacion":
    case "lc_preparar_vinculos_individuales":
    case "lc_preparar_correccion_lote":
    case "lc_estado":
    case "lc_preparar":
    case "lc_preparar_vinculos": {
      return propuestaSegura(data);
    }
    default:
      return data;
  }
}

function ajustesSeguros(value: unknown) {
  return Array.isArray(value) ? value.map(a =>
    escalares(a, ["movimiento", "importe", "estadoConciliacion", "ajusteElegible"])) : [];
}
function detalleLote(data: unknown) {
  const result = select(data, ["accion", "cuenta", "fecha", "lote", "moneda", "movimiento", "original", "auxiliar",
    "vigente", "diferencia", "bajas", "bloqueo", "revision",
    "linea", "statementId", "version", "importeBanco", "remanenteBanco", "diferenciaBanco"]);
  const { ajustes } = select(data, ["ajustes"]);
  if (Array.isArray(ajustes)) result.ajustes = ajustesSeguros(ajustes);
  const { lotes, aplicaciones } = select(data, ["lotes", "aplicaciones"]);
  if (Array.isArray(lotes)) result.lotes = lotes.map(l => select(l, ["lote", "auxiliar", "pendiente"]));
  if (Array.isArray(aplicaciones)) result.aplicaciones = aplicaciones.map(p => select(p, [
    "factura", "folio", "monto", "pago", "baja", "reemplazo", "individual", "rep", "folioRep",
  ]));
  return result;
}

function propuestaSegura(data: Data) {
  const output = select(data, ["id", "cuenta", "fecha", "vence", "version", "estado"]);
  const summary = select(data.resumen, ["accion"]).accion === "corregir_lote"
    ? detalleLote(data.resumen) : select(data.resumen, proposalFields);
  const { partidas } = select(data.resumen, ["partidas"]);
  if (Array.isArray(partidas)) summary.partidas = partidas.map(partidaSegura);
  if ("resumen" in data) output.resumen = data.resumen === null ? null : summary;
  const receipt = select(data.acuse, [
    "solicitud",
    "autor",
    "responsable", "factura",
    "fecha",
    "version",
    "estado",
    "pago",
    "movimiento",
    "lote", "anterior", "actual",
    "vinculo",
    "revision",
    "vinculos",
  ]);
  if (Array.isArray(receipt.vinculos))
    receipt.vinculos = receipt.vinculos.map((link) => ({ ...escalares(link, ["id"]), ...partidaSegura(link) }));
  if ("acuse" in data) output.acuse = data.acuse === null ? null : receipt;
  return output;
}
