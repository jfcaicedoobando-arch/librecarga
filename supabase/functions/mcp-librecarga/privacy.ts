type Data = Record<string, unknown>;

function select(value: unknown, fields: readonly string[]): Data {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    fields.filter((field) => Object.hasOwn(value, field)).map((field) => [field, (value as Data)[field]]),
  );
}

const proposalFields = [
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
  "naturaleza",
  "soporte",
  "aplicaciones",
  "statementId",
  "modo",
  "remanenteRemesa",
];

// La salida OAuth conserva los identificadores, importes y estados para conciliar.
// Las referencias y notas completas quedan disponibles en la revisión dentro del ERP.
export function oauthToolOutput(name: unknown, data: Data): Data {
  switch (name) {
    case "lc_consultar_banco":
      return {
        ...select(data, ["pagina", "siguientePagina", "moneda", "cuenta"]),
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
                line.coincidencias = line.coincidencias.map((match) => select(match, ["id", "rep"]));
              }
              return line;
            })
          : [],
      };
    case "lc_buscar_factura":
      return {
        ...select(data, ["pagina", "total", "ambiguo", "truncado", "siguientePagina", "siguientePaso"]),
        documentos: Array.isArray(data.documentos)
          ? data.documentos.map((document) =>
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
                "terceroId",
                "total",
                "saldoDecimal",
                "origen",
                "consultarMetodoEnBoveda",
              ]),
            )
          : [],
      };
    case "lc_revisar_lote_cobros":
      return detalleLote(data);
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

function detalleLote(data: unknown) {
  const result = select(data, ["accion", "cuenta", "fecha", "lote", "moneda", "movimiento", "original", "auxiliar",
    "vigente", "diferencia", "bajas", "bloqueo", "revision"]);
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
  if (Array.isArray(partidas))
    summary.partidas = partidas.map((line) =>
      select(line, [
        "linea",
        "movimiento",
        "fecha",
        "fechaMovimiento",
        "importe",
        "importeBanco",
        "remanenteBanco",
        "remanenteAuxiliar",
        "version",
        "versionLinea",
        "versionSaldo",
      ]),
    );
  if ("resumen" in data) output.resumen = data.resumen === null ? null : summary;
  const receipt = select(data.acuse, [
    "solicitud",
    "autor",
    "responsable",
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
    receipt.vinculos = receipt.vinculos.map((link) => select(link, ["id", "linea", "movimiento", "importe"]));
  if ("acuse" in data) output.acuse = data.acuse === null ? null : receipt;
  return output;
}
