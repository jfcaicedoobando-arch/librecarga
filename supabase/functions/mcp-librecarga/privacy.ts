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
  "requiereAviso", "avisoId", "estadoAviso", "versionAviso",
];

// Sólo los campos escalares del contrato pueden cruzar el límite. Filtrar
// también el desglose y los apuntes descartados, tanto con clave como OAuth.
function escalares(value: unknown, keys: string[]) {
  const fields = select(value, keys);
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v === null || typeof v !== "object"));
}

function partidaSegura(value: unknown) {
  const item = escalares(value, [
    "linea", "movimiento", "fecha", "fechaMovimiento", "importe", "importeBanco", "remanenteBanco",
    "remanenteAuxiliar", "version", "versionLinea", "versionSaldo", "disponible", "estadoConciliacion",
    "tipoRegistro", "elegible", "motivoElegibilidad", "referenciaCoincide", "cliente", "documentosTruncados",
    "cobros", "coincideCobro", "ajusteElegible",
    "requiereAviso", "avisoId", "estadoAviso", "versionAviso",
  ]);
  const { documentos } = select(value, ["documentos"]);
  if (Array.isArray(documentos)) item.documentos = documentos.map(d =>
    escalares(d, ["factura", "pago", "folio", "folioRep", "estadoRep", "monto"]));
  return item;
}

function opciones(value: unknown) {
  const out = escalares(value, ["linea", "statementId", "version", "fecha", "pendiente", "incompleta"]);
  const { individuales, grupos, aclaraciones } = select(value, ["individuales", "grupos", "aclaraciones"]);
  if (Array.isArray(individuales)) out.individuales = individuales.map(partidaSegura);
  if (Array.isArray(aclaraciones)) out.aclaraciones = aclaraciones.map(partidaSegura);
  if (Array.isArray(grupos)) out.grupos = grupos.map(g => {
    const group = escalares(g, ["requiereAviso", "avisoId", "estadoAviso", "versionAviso", "soloErp"]);
    const { partidas } = select(g, ["partidas"]);
    if (Array.isArray(partidas)) group.partidas = partidas.map(partidaSegura);
    return group;
  });
  return out;
}

export function salidaHerramienta(name: unknown, data: Data, oauth: boolean): Data {
  if (name === "lc_consultar_banco" || oauth) return oauthToolOutput(name, data);
  if (name === "lc_detalle_operativo" && "posibilidades" in data)
    return { ...data, posibilidades: opciones(data.posibilidades) };
  if (name === "lc_revisar_lote_cobros" && "ajustes" in data)
    return { ...data, ajustes: ajustesSeguros(data.ajustes) };
  // La propuesta anterior con clave conserva su forma. Las propuestas con
  // expediente usan siempre la misma lista permitida de campos que OAuth.
  if ((name === "lc_preparar" || name === "lc_preparar_vinculos" || name === "lc_estado") &&
    "requiereAviso" in select(data.resumen, ["requiereAviso"])) return propuestaSegura(data);
  return data;
}

// La salida OAuth conserva los identificadores, importes y estados para conciliar.
// Las referencias y notas completas quedan disponibles en la revisión dentro del ERP.
export function oauthToolOutput(name: unknown, data: Data): Data {
  switch (name) {
    case "lc_detalle_operativo":
      return "posibilidades" in data ? { ...data, posibilidades: opciones(data.posibilidades) } : data;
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
    receipt.vinculos = receipt.vinculos.map((link) => ({ ...escalares(link, ["id"]), ...partidaSegura(link) }));
  if ("acuse" in data) output.acuse = data.acuse === null ? null : receipt;
  return output;
}
