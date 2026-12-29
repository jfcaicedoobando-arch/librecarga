// Datos sintéticos de dos estados de cuenta. Cada operación valida su contrato
// y registra los intentos antes de responder, incluso si la UI maneja el error.
const params = new URLSearchParams(location.search);
const caso = params.get("ensayo");
const id = params.get("fx");
const fecha = "2026-08-17";
const referencia = "0000000001.0177.01";
export const cuenta = params.get("cuenta")!;
export const cierre = caso === "cerrado" ? fecha : null;
export const moneda = id ? "MXN" : "USD";
export const linea = {
  id: params.get("linea")!, fecha, referencia, concepto: id ? "E57 TRASPASO ENTRE CUENTAS" : "E62 TRASPASO ENTRE CUENTAS",
  importe: id ? 1700 : -100, statementId: crypto.randomUUID(), version: 2,
  saldo: null, archivo: "prueba.pdf", ocurrencia: 1, revision: null, vinculos: [],
};
const local = { cuenta, linea: linea.id, statementId: linea.statementId, version: linea.version };
const externa = { cuenta: crypto.randomUUID(), linea: crypto.randomUUID(), statementId: crypto.randomUUID(), version: 4 };
const origen = { ...(id ? externa : local), alias: "Banco USD", moneda: "USD", importe: 100, saldo: 500, proyectado: 400 };
const destino = { ...(id ? local : externa), alias: "Banco MXN", moneda: "MXN", importe: 1700, saldo: 200, proyectado: 1900 };
const seleccion = { cuenta, linea: linea.id, contraparte: externa.linea };
const vista = { ...seleccion, fecha, referencia, estado: "disponible", tipoCambio: 17, origen, destino, version: "a".repeat(64) };
const motivo = "Se cotejaron ambos estados de cuenta para el traspaso histórico";
const traspaso = crypto.randomUUID();
const registro = {
  ...vista, estado: "registrado", folio: "TR-QA-001", traspaso, version: "b".repeat(64),
  origen: { ...origen, movimiento: crypto.randomUUID(), pendiente: 0, saldo: 400, proyectado: 500 },
  destino: { ...destino, movimiento: crypto.randomUUID(), pendiente: 0, saldo: 1900, proyectado: 200 },
};
const reversion = {
  ...registro, estado: "revertido", version: "c".repeat(64),
  origen: { ...origen, movimiento: registro.origen.movimiento, pendiente: 100 },
  destino: { ...destino, movimiento: registro.destino.movimiento, pendiente: 1700 },
};
const propuesta = {
  id, accion: "traspaso_historico", version: "d".repeat(64), vence: "2027-01-05T23:10:00Z",
  resumen: { ...vista, motivo, ...(caso === "ajena" && { cuenta: externa.cuenta }) },
};
let estado = caso === "desactualizada" ? "desactualizada" : "pendiente";
let detalle: typeof registro | undefined;
const consultas: string[] = [];

export const usePermissions = () => ({ role: "contador", canPagarProveedor: true });
export const captureAuthDataScope = () => ({ role: "contador", organizationId: "empresa-aislada", userId: "usuario",
  generation: 1, isCurrent: () => true, assertCurrent: () => undefined });
export const captureAuthOperationScope = captureAuthDataScope;
export const useSoporteDeposito = () => ({ props: {} });
export const notifySuccess = () => undefined;
export const HistorialBancario = () => null;
export const TraspasoBanco = HistorialBancario;
export const AperturaBancaria = HistorialBancario;
export const CorregirLoteCobro = HistorialBancario;
export const RevertirVinculo = HistorialBancario;
export const DistribuirEvidencia = HistorialBancario;

const ok = (data: unknown) => ({ data, error: null });
function comprobar(condicion: boolean) {
  if (!condicion) {
    document.body.dataset.invalida = "true";
    throw new Error("RPC fuera de contrato");
  }
}

export const supabase = {
  rpc(nombre: string, { p_accion: accion, p_datos: datos }: { p_accion: string; p_datos: Record<string, unknown> }) {
    consultas.push(accion);
    document.body.dataset.acciones = consultas.join(",");
    comprobar(nombre === "fx_traspaso");
    const validar = (esperados: Record<string, unknown>) => comprobar(
      Object.keys(datos).length === Object.keys(esperados).length &&
      Object.entries(esperados).every(([key, valor]) => datos[key] === valor),
    );
    if (accion === "pares") {
      validar({ cuenta, linea: linea.id, inicio: fecha, fin: fecha });
      return ok({ pares: [detalle ?? vista], truncado: caso === "ambiguo" });
    }
    if (accion === "propuesta") {
      validar({ id });
      return ok({ ...propuesta, estado, acuse: estado === "registrada" ? { resultado: registro } : null });
    }
    if (accion === "detalle") {
      validar({ traspaso });
      return ok(detalle);
    }
    if (accion === "vista") {
      validar(seleccion);
      return ok(vista);
    }
    if (accion === "revertir") {
      validar({ traspaso, revision: registro.version, motivo: "Se revierte el registro completo por una duplicidad" });
      comprobar(detalle === registro);
      detalle = reversion;
      return ok(detalle);
    }
    comprobar(estado === "pendiente" && !detalle);
    if (accion === "aprobar" || accion === "rechazar") {
      comprobar(!!id);
      validar({ id, version: propuesta.version });
      if (accion === "rechazar") {
        estado = "rechazada";
        return ok({ estado });
      }
      if (caso === "cambio") return { data: null, error: { message: "MCP_REVISAR" } };
    } else {
      comprobar(!id && accion === "registrar" && /^[a-f0-9-]{36}$/.test(String(datos.clave)));
      validar({ ...seleccion, revision: vista.version, motivo, clave: datos.clave });
    }
    estado = "registrada";
    detalle = registro;
    return ok(detalle);
  },
};
