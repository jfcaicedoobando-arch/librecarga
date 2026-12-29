// Simula exclusivamente datos locales y comprueba la solicitud que envía el asistente real.
const query = new URLSearchParams(location.search);
const prueba = query.get("caso");
const org = crypto.randomUUID();
const factura = crypto.randomUUID();
const datos = {
  entrante: crypto.randomUUID(), proveedor: crypto.randomUUID(), embarque: crypto.randomUUID(), costo: crypto.randomUUID(),
  folio: "DN-FICTICIA", fecha: "2026-07-02", importe: 483.75, moneda: "USD", tipoCambio: 17.5432, motivo: "Factura de prueba",
};
const propuesta = {
  id: query.get("ag06"), accion: "factura_proveedor", estado: "pendiente", version: "b".repeat(64), datos,
  resumen: { concepto: "Flete marítimo" },
};
const documento = {
  id: datos.entrante, proveedor_id: datos.proveedor, embarque_id: datos.embarque, organization_id: org,
  archivo_path: "demo/flete.pdf", nombre_archivo: "flete.pdf", estado: "por_capturar", creado_en: datos.fecha,
  proveedores: { nombre: "Agente demo", origen_proveedor: "Extranjero" }, embarques: { expediente: "EXP-001" },
  created_at: "2026-07-03T12:00:00Z", monto_declarado: datos.importe, moneda_declarada: datos.moneda,
};
const costo = {
  id: datos.costo, embarque_id: datos.embarque, embarque_expediente: "EXP-001", concepto: "Flete marítimo",
  proveedor_id: prueba === "otro-proveedor" ? crypto.randomUUID() : datos.proveedor,
  monto: datos.importe, moneda: datos.moneda,
};
const duplicado = { id: "f-dupe", folio_interno: "FP-EJEMPLO", embarque_id: datos.embarque, embarques: documento.embarques };
const tablas: Record<string, unknown[]> = {
  embarque_facturas_entrantes: [documento], conceptos_costo: [costo], proveedor_facturas_conceptos: [],
  proveedor_facturas: prueba === "duplicado" ? [duplicado] : [],
};
const acciones: string[] = [];
const anotar = (accion: string) => {
  acciones.push(accion);
  document.body.dataset.acciones = acciones.join(",");
};
const check = (cond: boolean) => { if (!cond) throw new Error("Operación inesperada en el ensayo"); };
const ok = (data: unknown) => ({ data, error: null });
type Payload = Record<string, unknown>;

function insertar(p: Payload) {
  const f = p.p_factura as Payload;
  const lineas = p.p_lineas as Payload[];
  check(f.folio_proveedor === datos.folio && f.proveedor_id === datos.proveedor && f.fecha_emision === datos.fecha);
  check(f.tipo_cambio_usd === datos.tipoCambio && f.total === datos.importe && f.moneda === datos.moneda);
  check(f.embarque_id === datos.embarque && lineas.length === 1 && lineas[0].concepto_costo_id === datos.costo);
  check(lineas[0].monto === datos.importe);
  anotar("alta");
  return ok({ ...f, id: factura });
}

export const supabase = {
  from(tabla: string) {
    check(tabla in tablas);
    return {
      ...ok(tablas[tabla]),
      select() { return this; }, eq() { return this; }, neq() { return this; }, is() { return this; },
      in() { return this; }, order() { return this; }, limit() { return this; },
    };
  },
  rpc(nombre: string, p: Payload) {
    if (nombre === "validar_captura_entrante") {
      check(p.p_documento_id === datos.entrante);
      anotar("validar");
      return ok({ ok: true });
    }
    if (nombre === "crear_factura_proveedor_vinculada_rpc") return insertar(p);
    check(nombre === "ag06_propuesta" && p.p_id === propuesta.id);
    anotar(String(p.p_accion));
    if (p.p_accion === "detalle") {
      if (prueba === "vencida" && acciones.includes("validar")) return ok({ ...propuesta, estado: "vencida" });
      return ok(propuesta);
    }
    check(p.p_version === propuesta.version);
    if (p.p_accion === "rechazar") return ok({ estado: "rechazada" });
    check(p.p_accion === "aprobar" && p.p_factura === factura);
    if (prueba === "reintento" && acciones.filter(a => a === "aprobar").length === 1) throw new Error("Sin red");
    return ok({ estado: "registrado", factura });
  },
};

const usuario = { id: crypto.randomUUID() };
const categoria = { id: crypto.randomUUID(), tipo_contable: "CostoDirectoEmbarque", nombre: "Costo directo" };
export const usePermissions = () => ({ canCapturarFacturaProveedor: true });
export const useAuth = () => ({ user: usuario });
export const useOrgActiva = () => ({ organizationId: org });
export const useOrgFilter = useOrgActiva;
export const captureAuthOperationScope = () => ({ isCurrent: () => true, assertCurrent: () => undefined, organizationId: org });
export class AuthOperationChangedError extends Error {}
export const fetchCostosConFactura = async () => new Set();
export const useTcDofPorFecha = () => ({ data: null });
export const usePresupuestoCategorias = () => ({ data: [categoria] });
export const useProveedoresLite = () => ({ data: [{ id: datos.proveedor, nombre: documento.proveedores.nombre }] });
export const useConceptosCostoAbiertos = () => ({ data: [costo] });
export const AvisoAnticipoEmbarque = () => null;
export const SugerirEmbarqueBlock = () => null;
export const registrarActividad = async () => undefined;
export const copiarArchivosEntranteAFactura = async () => anotar("copiar");
export const notifyError = (_: unknown, aviso: { title: string }) => { document.body.dataset.error = aviso.title; };
export const notifySuccess = () => undefined;
export const notifyWarning = notifyError;
export const notifyInfo = notifySuccess;
export const reportCaughtError = notifyError;
export const useCapturarFacturaEntrante = () => ({
  mutateAsync: async (args: { id: string; facturaId: string }) => {
    check(args.id === datos.entrante && args.facturaId === factura);
    anotar("marcar");
  },
});
export const crearAjustesFacturaProveedor = async () => ({ ajustesCreados: 0 });
export const insertarConceptosCfdi = async () => anotar("partidas");
export const parseCfdiXml = () => { throw new Error("Fuera del ensayo"); };
export const validarCuadreCfdi = parseCfdiXml;
export const subirArchivosCfdiFactura = parseCfdiXml;
export const vincularFacturaAConceptos = parseCfdiXml;
export const crearConceptoCostoYVincular = parseCfdiXml;
