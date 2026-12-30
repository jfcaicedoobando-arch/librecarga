// Doble de los servicios remotos para el ensayo en memoria. No lee datos reales.
const params = new URLSearchParams(location.search);
const caso = params.get("ensayo");
const cuenta = params.get("cuenta")!;
const linea = params.get("linea")!;
const id = params.get("ag19") ?? crypto.randomUUID();
const empresa = crypto.randomUUID();
const rol = caso === "lectura" ? "tesorero" : "contador";
const cliente = { id: crypto.randomUUID(), nombre: "Cliente sintético de ensayo" };
const ignorado = caso === "ignorado" || caso === "vinculado";
const reutilizar = ignorado || caso === "reusar";
const fecha = ignorado ? "2026-08-10" : "2026-08-04";
const importe = ignorado ? 17472 : 37890;
const referencia = "REF-ENSAYO";
const movimiento = crypto.randomUUID();
const statementId = crypto.randomUUID();
export const segunda = crypto.randomUUID();
export const datosCuenta = { id: cuenta, organization_id: empresa, moneda: "USD", numero_cuenta: "5614", banco: "BBVA" };
export const useOrganization = () => ({ organization: { id: empresa, nombre: caso === "empresa" ? "QA" : "Elogistix" } });
export const usePermissions = () => ({ role: rol, canCapturarMovimientoBancario: true });
export const captureAuthDataScope = () => ({ role: rol, organizationId: empresa, userId: "usuario-ensayo",
  generation: 1, isCurrent: () => true, assertCurrent: () => undefined });
export const captureAuthOperationScope = captureAuthDataScope;
export const useClientesForSelect = () => ({ data: [cliente], isSuccess: true });
export const notifySuccess = () => undefined;
export const notifyError = () => { throw new Error("Error en el ensayo"); };
export const HistorialBancario = () => null;
export const TraspasoBanco = HistorialBancario;
export const AperturaBancaria = HistorialBancario;
export const CorregirLoteCobro = HistorialBancario;
export const RevertirVinculo = HistorialBancario;
export const fetchLibroPagos = async () => ({ pagos: [] });

const facturas = [
  { folio: "937", subtotal: 5450, iva: 20, total: 5470, totalMigrado: 5450, estado: "incompleta" },
  { folio: "939", subtotal: 26000, iva: 100, total: 26100, totalMigrado: null, estado: "ausente" },
  { folio: "940", subtotal: 6300, iva: 20, total: 6320, totalMigrado: 6320, estado: "coincide" },
].map(f => ({ ...f, uuid: crypto.randomUUID(), bloqueo: null }));
const docs = facturas.map(f => ({ id: crypto.randomUUID(), cliente_id: cliente.id, tamano_bytes: 3096, nombre: f.folio + ".xml" }));
export const useClienteDocumentos = (c: string) => ({
  isSuccess: true, data: c === cliente.id ? [...docs, { ...docs[0], id: "otro", nombre: "descartar.pdf" }] : [],
});
let acuse: { movimiento: string; aplicacion: string } | null = null;
let motivo = "Revisión sintética del depósito";
let manual = false;
const ok = (data: unknown) => ({ data, error: null });
function comprobar(valor: boolean) {
  if (valor) return;
  document.body.dataset.invalida = "true";
  throw new Error("Llamada fuera de contrato");
}

function resumen(solicitud: string) {
  return { id: solicitud, linea, cuenta: caso === "ajena" ? crypto.randomUUID() : cuenta, fecha, importe,
    movimiento: reutilizar ? movimiento : null, modo: ignorado ? "ignorado" : "historico", moneda: "USD",
    cliente: ignorado ? null : cliente.id, nombreCliente: ignorado ? null : cliente.nombre,
    referencia, referenciaMovimiento: reutilizar ? "01" : null,
    conceptoIgnorado: ignorado ? "Abono previo en el auxiliar" : null, motivoIgnorar: ignorado ? "Revisión manual previa" : null,
    tipoCambio: ignorado ? null : 17, saldo: 1250.25, efecto: reutilizar ? 0 : importe,
    motivo: solicitud === segunda ? "Segunda revisión" : motivo, revision: solicitud.repeat(2).slice(0, 64),
    vence: new Date(Date.now() + (caso === "vencida" ? -100 : 600000)).toISOString(),
    bloqueo: caso === "bloqueo" ? "Existe otra aplicación de la factura." : null,
    facturas: ignorado ? [] : facturas, acuse };
}

function bandeja() {
  const existe = { id: movimiento, fecha, importe, referencia: "01", concepto: "Abono previo en el auxiliar",
    version: "mov-1", aplicado: 0, tipoRegistro: "otro", cobros: caso === "vinculado" ? 1 : 0, elegible: !ignorado,
    estadoConciliacion: ignorado ? "Ignorado" : "Pendiente", motivoIgnorar: ignorado ? "Revisión manual previa" : null };
  const movimientos = Array.from({ length: 22 }, (_, i) => ({
    ...existe, id: crypto.randomUUID(), concepto: "Otro cobro " + i, fecha: "2026-08-12", importe: i + 1, elegible: true,
    estadoConciliacion: "Pendiente", motivoIgnorar: null,
  }));
  const vinculos = acuse ? [{ id: acuse.aplicacion, movimiento, motivo, importe, historicoERP: true }] : [];
  return ok({ moneda: "USD", cierre: caso === "cerrado" ? "2026-08-31" : null, corte: "2026-08-01",
    filas: [{ id: linea, fecha, importe, referencia, concepto: "Depósito de ensayo", saldo: null, archivo: "agosto.pdf",
      ocurrencia: 1, version: 3, statementId, versionLinea: acuse ? "v2" : "v1", revision: null, vinculos }],
    movimientos: reutilizar ? [...movimientos, existe] : movimientos });
}

const intentos: string[] = [];
function registrar(nombre: string) {
  intentos.push(nombre);
  document.body.dataset.acciones = intentos.join(",");
}
type Datos = Record<string, unknown>;
type Peticion = { p_accion: string; p_datos: Datos; p_cuenta?: string; p_linea?: string };
export const supabase = {
  functions: { invoke: (nombre: string, { body }: { body: Datos }) => {
    comprobar(nombre === "mcp-librecarga/ag19" && body.cuenta === cuenta && body.linea === linea);
    comprobar(body.statementId === statementId && body.version === 3 && !!body.clave && !manual);
    comprobar(body.movimiento === (reutilizar ? movimiento : undefined));
    if (ignorado) comprobar(!body.documentos && !body.cliente && !body.tipoCambio);
    else {
      comprobar(body.cliente === cliente.id && body.tipoCambio === 17);
      comprobar(JSON.stringify(body.documentos) === JSON.stringify(docs.map(d => d.id)));
    }
    manual = true;
    motivo = String(body.motivo);
    registrar("preparar");
    return ok(resumen(id));
  } },
  rpc: (nombre: string, { p_accion: accion, p_cuenta, p_datos: datos, p_linea }: Peticion) => {
    if (nombre === "banco_operar") {
      comprobar(accion === "revisar" && p_cuenta === cuenta && datos.inicio === "2026-08-01" && datos.fin === "2026-08-31");
      return bandeja();
    }
    if (nombre === "banco_estado_pdf") {
      comprobar(accion === "listar" && p_cuenta === cuenta);
      return ok([]);
    }
    if (nombre === "banco_expediente_cobro") {
      comprobar(accion === "consultar" && p_linea === linea);
      return ok({ version: 3, vigente: true, correcciones: [], historial: [] });
    }
    comprobar(nombre === "ag19_erp");
    return operarAg19(accion, datos);
  },
};

function operarAg19(accion: string, datos: Datos) {
  registrar(accion);
  if (accion === "consultar") {
    comprobar(datos.linea === linea);
    return ok(acuse ? [resumen(id)] : []);
  }
  comprobar(datos.id === id || datos.id === segunda);
  if (accion === "leer") return ok(resumen(String(datos.id)));
  if (accion === "descargar") {
    comprobar(!!acuse);
    return ok(btoa("%PDF-1.4\nEnsayo\n%%EOF"));
  }
  comprobar(accion === "confirmar" && !acuse && datos.ordenante === true && datos.fiscal === !ignorado);
  comprobar(datos.revision === resumen(String(datos.id)).revision && atob(String(datos.archivo)).startsWith("%PDF-"));
  if (caso === "cambio") return { data: null, error: { message: "AG19_CAMBIO" } };
  acuse = { movimiento, aplicacion: crypto.randomUUID() };
  return ok(resumen(String(datos.id)));
}
