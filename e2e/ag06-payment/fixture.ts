// Adaptadores exclusivos del ensayo local. Ningún cliente de red entra al bundle.
const query = new URLSearchParams(location.search);
const mcp = query.has("ag06");
export const cuenta = crypto.randomUUID();
const factura = crypto.randomUUID();
const folio = mcp ? "FP-000126" : "FP-000121";
export const linea = {
  id: query.get("linea")!, statementId: crypto.randomUUID(), version: 1, fecha: mcp ? "2026-08-26" : "2026-08-21",
  concepto: "Transferencia internacional", referencia: "SWIFT-QA", importe: mcp ? -40629 : -60435, saldo: null,
  archivo: "prueba.pdf", ocurrencia: 1, revision: null, vinculos: [],
};
const importe = mcp ? 5453 : 6403;
const remanenteBanco = Math.abs(linea.importe) - importe;
const resumen = {
  cuenta, factura, importe, remanenteBanco, linea: linea.id, statementId: linea.statementId, versionDocumento: 1,
  fecha: linea.fecha, moneda: "USD", tipoCambio: 16.9583, accion: "pago_historico", estado: "propuesta",
  folioInterno: folio, documento: "DEBIT-1263", tercero: "Naviera de prueba", version: "a".repeat(64),
  soporte: "Desglose de la orden SWIFT-QA", motivo: "Pago de proveedor omitido",
  saldo: -63537.22, saldoFinal: -(63537.22 + importe), cartera: importe, carteraFinal: 0,
  importeBanco: linea.importe, pendienteBanco: Math.abs(linea.importe),
};
const propuesta = { id: query.get("ag06"), accion: "pago_historico", estado: "pendiente", datos: {}, resumen, version: "b".repeat(64) };
const resultado = { estado: "registrado", pago: crypto.randomUUID(), movimiento: crypto.randomUUID(), vinculo: crypto.randomUUID(),
  linea: linea.id, factura, importe, remanenteBanco };
const org = "empresa-aislada";
const ok = (data: unknown) => ({ data, error: null });
const check = (cond: boolean) => { if (!cond) throw new Error("Petición inválida"); };
export const usePermissions = () => ({ role: "contador", canPagarProveedor: true });
export const captureAuthDataScope = () => ({ role: "contador", organizationId: org, userId: "usuario",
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

const consultas: string[] = [];
export const supabase = {
  from(tabla: string) {
    check(tabla === "proveedor_facturas" && !mcp);
    return {
      select() { return this; },
      eq(key: string, value: string) { check(value === (key === "organization_id" ? org : folio)); return this; },
      is() { return this; }, maybeSingle() { return ok({ id: factura }); },
    };
  },
  rpc(nombre: string, p: Record<string, unknown>) {
    const accion = mcp ? p.p_accion : p.p_revisado ? "aprobar" : "detalle";
    check(nombre === (mcp ? "ag06_propuesta" : "ag06_pago_historico"));
    if (mcp) check(p.p_id === propuesta.id);
    else {
      const d = p.p_datos as Record<string, unknown>;
      check(p.p_org === org && d.importe === importe && d.factura === factura && d.linea === linea.id && d.cuenta === cuenta);
    }
    check(consultas.length === 0 ? accion === "detalle" : consultas.length === 1 && accion === "aprobar");
    consultas.push(String(accion));
    document.body.dataset.acciones = consultas.join(",");
    if (accion === "detalle") return ok(mcp ? propuesta : resumen);
    check(p.p_version === (mcp ? propuesta.version : resumen.version));
    if (!mcp) check(Boolean(p.p_clave));
    return ok(resultado);
  },
};
