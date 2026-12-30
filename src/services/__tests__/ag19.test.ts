// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  confirmarAg19, consultarAg19, descargarAvisoAg19, leerAg19, mensajeAg19,
  prepararAg19, type PropuestaAg19,
} from "../ag19";

const dobles = vi.hoisted(() => ({ organizationId: "empresa-qa" as string | null, rpc: vi.fn(), invoke: vi.fn(), assertCurrent: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: dobles.rpc, functions: { invoke: dobles.invoke } },
}));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => dobles }));

const uuid = (n: number) => `12345678-1234-4333-8888-00000000000${n}`;
const pedido = {
  clave: uuid(1), cuenta: uuid(2), linea: uuid(3), statementId: uuid(4), version: 3,
  motivo: "Cotejo de los CFDI del laboratorio", cliente: uuid(5), documentos: [uuid(6)], tipoCambio: 18,
};
const propuesta: PropuestaAg19 = {
  id: uuid(7), cuenta: pedido.cuenta, linea: pedido.linea, fecha: "2026-08-04", moneda: "USD", importe: 5470,
  modo: "historico", movimiento: null, cliente: pedido.cliente, nombreCliente: "Cliente QA",
  tipoCambio: 18, referencia: "QA", referenciaMovimiento: null, motivo: pedido.motivo, saldo: 320, efecto: 5470,
  vence: "2026-12-29T23:59:00Z", revision: "version-qa", bloqueo: null, acuse: null,
  facturas: [{ folio: "937", uuid: uuid(8), subtotal: 5450, iva: 20, total: 5470,
    totalMigrado: 5450, estado: "incompleta", bloqueo: null }],
};
const datos = "%PDF-1.7 aviso sintetico de prueba %%EOF";
const pdf = new File([datos], "ejemplo.pdf", { type: "application/pdf" });
const revision = { ordenante: true, fiscal: true };

describe("AG19 · contrato de revisión histórica", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("sin empresa activa no solicita archivos ni crea una propuesta", async () => {
    dobles.organizationId = null;
    try {
      await expect(prepararAg19(pedido)).rejects.toThrow("AG19_PERMISO");
      expect(dobles.invoke).not.toHaveBeenCalled();
    } finally {
      dobles.organizationId = "empresa-qa";
    }
  });

  it("envía sólo los identificadores de documentos y valida las respuestas de Edge", async () => {
    dobles.invoke.mockResolvedValueOnce({ data: { ...propuesta, xml: "privado" } })
      .mockResolvedValueOnce({ error: new Error("Sin conexión") })
      .mockResolvedValueOnce({ data: { error: "AG19_XML" } })
      .mockResolvedValueOnce({ data: { ...propuesta, moneda: "MXN" } });
    expect(await prepararAg19(pedido)).toEqual(propuesta);
    expect(dobles.invoke).toHaveBeenCalledWith("mcp-librecarga/ag19", { body: pedido, headers: { "x-organization-id": "empresa-qa" } });
    await expect(prepararAg19(pedido)).rejects.toThrow("Sin conexión");
    await expect(prepararAg19(pedido)).rejects.toThrow("AG19_XML");
    await expect(prepararAg19(pedido)).rejects.toThrow();
    expect(dobles.rpc).not.toHaveBeenCalled();
  });

  it("consulta la propuesta, el historial y presenta errores sin detalles internos", async () => {
    dobles.rpc.mockResolvedValueOnce({ data: propuesta }).mockResolvedValueOnce({ data: [propuesta] })
      .mockResolvedValueOnce({ error: { message: "AG19_PERMISO", details: "privado" } });
    expect(await leerAg19(propuesta.id)).toEqual(propuesta);
    expect(await consultarAg19(pedido.linea)).toEqual([propuesta]);
    expect(dobles.rpc).toHaveBeenCalledWith("ag19_erp", { p_accion: "consultar", p_datos: { linea: pedido.linea } });
    await expect(leerAg19(propuesta.id)).rejects.toThrow("AG19_PERMISO");
    expect(mensajeAg19(new Error("AG19_PERMISO"))).toMatch(/permisos/);
    expect(mensajeAg19(new Error("DETALLE INTERNO"))).toMatch(/historial/);
    expect(mensajeAg19("AG19_XML")).toMatch(/historial/);
  });

  it("rechaza un PDF ausente, excesivo o inválido y las declaraciones incompletas", async () => {
    for (const archivo of [new File([], "vacio.pdf"), new File([datos], "otro.xml", { type: "text/xml" }),
      new File([new Uint8Array(4194305)], "grande.pdf", { type: "application/pdf" })]) {
      await expect(confirmarAg19(propuesta, archivo, revision)).rejects.toThrow("AG19_AVISO");
    }
    await expect(confirmarAg19(propuesta, pdf, { ...revision, fiscal: false })).rejects.toThrow("AG19_AVISO");
    await expect(confirmarAg19(propuesta, pdf, { ...revision, ordenante: false })).rejects.toThrow("AG19_AVISO");
    expect(dobles.rpc).not.toHaveBeenCalled();
  });

  it("impide confirmar si el archivo no se puede leer o cambió la sesión", async () => {
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementationOnce(function (this: FileReader) {
      this.dispatchEvent(new ProgressEvent("error"));
    });
    await expect(confirmarAg19(propuesta, pdf, revision)).rejects.toThrow("AG19_AVISO");
    dobles.assertCurrent.mockImplementationOnce(() => { throw new Error("Otra empresa"); });
    await expect(confirmarAg19(propuesta, pdf, revision)).rejects.toThrow("Otra empresa");
    expect(dobles.rpc).not.toHaveBeenCalled();
  });

  it("vincula la revisión y el aviso al acuse sin reenviar saldos ni facturas", async () => {
    const acuse = { movimiento: uuid(8), aplicacion: uuid(9) };
    dobles.rpc.mockResolvedValue({ data: { ...propuesta, acuse } });
    expect((await confirmarAg19(propuesta, pdf, revision)).acuse).toEqual(acuse);
    expect(dobles.rpc).toHaveBeenCalledWith("ag19_erp", {
      p_accion: "confirmar", p_datos: { id: propuesta.id, revision: propuesta.revision, archivo: btoa(datos), ...revision },
    });
    const ignorado = { ...propuesta, modo: "ignorado" as const, efecto: 0, facturas: [] };
    await confirmarAg19(ignorado, pdf, { ordenante: true, fiscal: false });
    expect(dobles.rpc).toHaveBeenCalledTimes(2);
  });

  it("descarga el PDF por id y libera la URL local", async () => {
    vi.useFakeTimers();
    const crear = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:aviso");
    const liberar = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clic = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    dobles.rpc.mockResolvedValue({ data: btoa(datos) });
    await descargarAvisoAg19(propuesta.id);
    expect(dobles.rpc).toHaveBeenCalledWith("ag19_erp", { p_accion: "descargar", p_datos: { id: propuesta.id } });
    expect(crear).toHaveBeenCalledWith(expect.objectContaining({ type: "application/pdf", size: datos.length }));
    expect(clic).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1000);
    expect(liberar).toHaveBeenCalledWith("blob:aviso");
  });
});
