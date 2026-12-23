/** Traducción de presentación: nunca se aplica a nombres, rutas ni texto libre. */
export type IdiomaCotizacionPdf = "es" | "en";
export type TraducirPdf = (texto: string) => string;

const ingles: Record<string, string> = {
  "Cotización": "Quotation", "Estado": "Status", "Fecha": "Date", "Vigencia": "Validity",
  "Tarifa válida desde": "Rate valid from", "Operación estimada": "Estimated operation",
  "Ingreso al almacén": "Warehouse entry", "Salida estimada del almacén": "Estimated warehouse exit",
  "Unidades en almacenaje": "Units in storage", "Prospecto": "Prospect",
  "Destinatario": "Recipient", "Destinatario (Prospecto)": "Recipient (Prospect)",
  "Borrador": "Draft", "Solicitada": "Requested", "Enviada": "Sent", "Aceptada": "Accepted",
  "Rechazada": "Rejected", "Vencida": "Expired", "Cancelada": "Cancelled",
  "Conceptos de Venta": "Sales charges", "Conceptos en USD": "Charges in USD",
  "Conceptos en MXN": "Charges in MXN", "Sin conceptos para mostrar.": "No charges to display.",
  "Descripción": "Description", "Trat. IVA": "VAT type", "Unidad": "Unit", "Cant.": "Qty.",
  "P. Unit.": "Unit price", "IVA": "VAT", "Base + IVA": "Base + VAT", "Subtotal": "Subtotal",
  "Total": "Total", "Total neto": "Net total", "Total provisional": "Provisional total",
  "ISR retenido": "Income tax withheld", "IVA retenido": "VAT withheld", "Por confirmar": "To be confirmed",
  "Exento": "Exempt", "No objeto": "Out of scope", "Notas": "Notes",
  "Datos del Prospecto": "Prospect details", "Empresa": "Company", "Contacto": "Contact", "Teléfono": "Phone",
  "Datos Generales": "General information", "Mercancía": "Cargo", "Modo": "Mode", "Tipo": "Type",
  "Origen": "Origin", "Destino": "Destination", "Operador": "Operator", "Seguro": "Insurance",
  "Tiempo de tránsito": "Transit time", "Frecuencia": "Frequency", "Ruta": "Route",
  "Tipo de movimiento": "Movement type", "Tipo de cambio USD/MXN": "USD/MXN exchange rate",
  "Días libres en destino": "Free days at destination", "Carta garantía": "Guarantee letter",
  "Días libres de almacenaje": "Free storage days", "Tipo de Embarque": "Shipment type",
  "Tipo de Contenedor": "Container type", "Peso": "Weight", "Tipo de Carga": "Cargo type",
  "Sector Económico": "Economic sector", "Peso físico": "Actual weight", "No capturado": "Not provided",
  "Volumen": "Volume", "Piezas": "Pieces", "Marítimo": "Ocean", "Aéreo": "Air", "Terrestre": "Road",
  "Almacenaje": "Warehousing", "Importación": "Import", "Exportación": "Export", "Nacional": "Domestic",
  "Carga General": "General cargo", "Carga general": "General cargo", "Carga peligrosa": "Dangerous goods",
  "Peligrosa": "Dangerous goods", "Ligero": "Light", "Pesado": "Heavy", "Sí": "Yes", "No": "No",
  "Condiciones de transporte aéreo": "Air transport conditions", "Baterías de litio": "Lithium batteries",
  "Expedidor conocido (Known Shipper)": "Known Shipper", "Tipo de avión": "Aircraft type",
  "PAX (avión de pasajeros)": "PAX (passenger aircraft)", "CAO (sólo carguero)": "CAO (cargo aircraft only)",
  "Escalas": "Stops", "Vuelo directo": "Direct flight", "Descripción de la mercancía": "Cargo description",
  "Descripción Adicional": "Additional description", "Dimensiones": "Dimensions", "Alto (cm)": "Height (cm)",
  "Largo (cm)": "Length (cm)", "Ancho (cm)": "Width (cm)", "Volumen m³": "Volume m³",
  "Peso vol. (kg)": "Vol. weight (kg)", "Total piezas": "Total pieces", "Volumen total": "Total volume",
  "Peso volumétrico total": "Total volumetric weight", "Tránsito": "Transit", "días": "days",
  "Contenedor": "Container", "contenedor": "container", "embarque": "shipment", "Embarque": "Shipment",
  "Viaje": "Trip", "viaje": "trip", "Servicio": "Service", "servicio": "service", "Pieza": "Piece",
  "Flete marítimo": "Ocean freight", "Flete aéreo": "Air freight", "Flete terrestre": "Road freight",
  "Documento generado electrónicamente": "Electronically generated document", "Generado el": "Generated on",
  "Página": "Page", "de": "of", "Gestión comercial": "Commercial",
  "Información financiera": "Financial information", "Documento interno": "Internal document",
  "Tarifario Informativo": "Informative rate sheet", "Tarifario informativo": "Informative rate sheet",
  "Emisión": "Issued on", "Ejecutivo": "Account executive", "Cliente": "Customer",
  "Tarifas vigentes": "Current rates", "Modalidad / Equipo": "Mode / Equipment", "Precio": "Price",
  "Porta Contenedor": "Container chassis",
  "Documento informativo sin compromiso comercial. Las tarifas están sujetas a disponibilidad y a los términos vigentes.":
    "Informational document without commercial commitment. Rates are subject to availability and current terms.",
  "Importes provisionales. La evaluación fiscal debe resolverse antes de enviar o aceptar esta cotización.":
    "Provisional amounts. The tax assessment must be resolved before sending or accepting this quotation.",
  "Los impuestos se agrupan por tasa en el total del documento. Las columnas Base + IVA no descuentan retenciones.":
    "Taxes are grouped by rate in the document totals. Base + VAT columns do not deduct withholding taxes.",
  "* El IVA se aplica según el tratamiento fiscal de cada concepto.":
    "* VAT applies according to the tax treatment of each charge.",
};

export function traductorCotizacion(idioma: IdiomaCotizacionPdf = "es"): TraducirPdf {
  return (texto) => idioma === "en" ? ingles[texto] ?? texto : texto;
}

/** Sólo valores generados de días/seguro/TC y enumeraciones; nunca texto libre. */
export function traducirDatosCotizacion(items: Array<[string, string]>, idioma: IdiomaCotizacionPdf): Array<[string, string]> {
  const t = traductorCotizacion(idioma);
  const enums = new Set(["Modo", "Tipo", "Seguro", "Carta garantía", "Peso", "Tipo de Carga", "Peso físico", "Baterías de litio", "Expedidor conocido (Known Shipper)", "Tipo de avión"]);
  const dias = new Set(["Vigencia", "Tiempo de tránsito", "Días libres en destino", "Días libres de almacenaje"]);
  return items.map(([label, value]) => {
    let translated = value;
    if (enums.has(label)) translated = t(value);
    if (idioma === "en") {
      if (dias.has(label)) translated = value.replace(/\bdías\b/g, "days").replace(/\bdía\b/g, "day");
      if (label === "Seguro") translated = translated.replace(/^Sí —/, "Yes —");
      if (label === "Tipo de cambio USD/MXN") translated = value.replace("referencia; importes en moneda original", "reference; amounts in original currency");
      if (label === "Escalas" && value === "Vuelo directo") translated = t(value);
    }
    return [t(label), translated];
  });
}