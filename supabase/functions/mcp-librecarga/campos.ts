type Data = Record<string, unknown>;

export function select(value: unknown, fields: readonly string[]): Data {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    fields.filter((field) => Object.hasOwn(value, field)).map((field) => [field, (value as Data)[field]]),
  );
}

export function escalares(value: unknown, keys: string[]) {
  const fields = select(value, keys);
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v === null || typeof v !== "object"));
}

function facturaProveedor(value: unknown) {
  return escalares(value, [
    "id", "accion", "estado", "aprobacion", "folioInterno", "folioProveedor", "proveedor", "embarque",
    "expediente", "fecha", "moneda", "total", "saldo", "saldoDecimal", "liquidacion", "tienePDF", "mismaFecha",
  ]);
}

function anticipo(data: Record<string, unknown>) {
  const out = escalares(data, ["id", "cuenta", "fecha", "vence", "version", "estado"]);
  out.resumen = escalares(data.resumen, ["accion", "linea", "embarque", "proveedor", "anticipo", "importe",
    "moneda", "fecha", "numeroPartidas", "version"]);
  if ("acuse" in data) out.acuse = data.acuse === null ? null : {
    ...escalares(data.acuse, ["solicitud", "estado", "movimiento", "vinculo"]),
    resultado: escalares(select(data.acuse, ["resultado"]).resultado, ["estado", "anticipo", "movimiento", "vinculo",
      "importe", "moneda", "linea", "numeroPartidas", "remanenteBanco", "estadoEmbarque"]),
  };
  return out;
}

export function lecturaProveedor(name: unknown, data: Data) {
  if (name === "lc_preparar_aplicacion_anticipo_proveedor" ||
    (name === "lc_estado" && select(data.resumen, ["accion"]).accion === "anticipo_proveedor")) return anticipo(data);
  const pagina = escalares(data, ["pagina", "limite", "siguientePagina"]);
  const costos = Array.isArray(data.costos)
    ? data.costos.map(c => escalares(c, ["id", "moneda", "monto", "estado", "proveedor", "importe", "embarque"])) : [];
  if (name === "lc_buscar_duplicados_proveedor") return {
    ...pagina, ...escalares(data, ["total"]),
    documentos: Array.isArray(data.documentos) ? data.documentos.map(facturaProveedor) : [],
  };
  if (name === "lc_expediente_factura_proveedor") return {
    ...pagina, ...facturaProveedor(data), costos,
    pagos: Array.isArray(data.pagos) ? data.pagos.map(p =>
      escalares(p, ["id", "fecha", "importe", "moneda", "ajuste", "anticipoAplicado", "cuenta", "lote", "movimiento"])) : [],
  };
  if (name === "lc_consultar_embarque") return {
    ...pagina, ...escalares(data, ["embarque", "expediente", "estado", "house", "master", "contenedor", "fechasFclAplican"]), costos,
    facturas: Array.isArray(data.facturas) ? data.facturas.map(facturaProveedor) : [],
    contenedores: Array.isArray(data.contenedores) ? data.contenedores.map(c =>
      escalares(c, ["id", "numero", "house", "fechaDescarga", "fechaDevolucion"])) : [],
    entrantes: Array.isArray(data.entrantes) ? data.entrantes.map(e =>
      escalares(e, ["id", "proveedor", "estado", "folio", "importe", "moneda", "factura", "tienePDF"])) : [],
  };
}
