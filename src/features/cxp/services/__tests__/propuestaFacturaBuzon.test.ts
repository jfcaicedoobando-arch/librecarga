import { beforeEach, describe, expect, it, vi } from "vitest";
import { consultarAG06, type PropuestaAG06 } from "@/services/ag06";
import { buildPayload, initialValues } from "../../hooks/useNuevaFacturaProveedorForm.helpers";
import { leerPropuestaFacturaBuzon, prepararFacturaBuzon } from "@/features/cxp/services";
import { validarAntesDeCrearDesdeBuzon } from "../propuestaFacturaBuzon";
import type { EntranteParaCaptura } from "../../types/entranteCaptura";

const mocks = vi.hoisted(() => ({ entradas: vi.fn(), actual: vi.fn() }));
vi.mock("@/services/ag06", () => ({ consultarAG06: vi.fn() }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ assertCurrent: mocks.actual }) }));
vi.mock("../facturasEntrantes", () => ({ listarFacturasEntrantesPorEmbarque: mocks.entradas }));

const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const datos = {
  entrante: uuid(1), proveedor: uuid(2), embarque: uuid(3), costo: uuid(4), folio: "DN-PRUEBA",
  fecha: "2026-06-01", importe: 195.75, tipoCambio: 17.8123, moneda: "USD", motivo: "Documento revisado",
} as const;
const propuesta: PropuestaAG06 = {
  id: uuid(5), accion: "factura_proveedor", estado: "pendiente", version: "a".repeat(64),
  datos, resumen: { concepto: "Flete" },
};
const entrada: EntranteParaCaptura = {
  id: datos.entrante, nombreArchivo: "flete.pdf", archivoPath: "doc/flete.pdf",
  proveedorId: datos.proveedor, embarqueId: datos.embarque, expediente: "EXP-001",
  xmlPath: null, xmlNombre: null, totalDetectado: null, monedaDetectada: null,
};
const row = {
  id: entrada.id, archivo_path: entrada.archivoPath, estado: "por_capturar",
  proveedor_id: datos.proveedor, embarque_id: datos.embarque, organization_id: "org",
};
const factura = {
  ...buildPayload({
    values: { ...initialValues(), provId: datos.proveedor, moneda: datos.moneda, tc: String(datos.tipoCambio),
      folio: datos.folio, emision: datos.fecha, subtotal: String(datos.importe) },
    total: datos.importe, pendingCfdi: null, vinculos: {}, embarqueOrigenId: datos.embarque, userId: "usr",
  }),
  vinculosAtomicos: [{ concepto_costo_id: datos.costo, descripcion: "Flete", monto: datos.importe }],
};
const preparada = prepararFacturaBuzon(entrada, { ...datos, id: propuesta.id, version: propuesta.version, concepto: "Flete" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(consultarAG06).mockResolvedValue(propuesta);
  mocks.entradas.mockResolvedValue([row]);
});

describe("Captura de propuesta MCP en el buzón", () => {
  it("una propuesta de reasignación no puede abrir la captura ni leer los PDF", async () => {
    vi.mocked(consultarAG06).mockResolvedValue({ ...propuesta, accion: "reasignar" });
    await expect(leerPropuestaFacturaBuzon(propuesta.id, "org")).rejects.toThrow(/no corresponde/);
    expect(mocks.entradas).not.toHaveBeenCalled();
  });

  it("trae el PDF de la organización, precarga una partida y vuelve a verificar antes del alta", async () => {
    const { revision } = await leerPropuestaFacturaBuzon(propuesta.id, "org");
    expect(revision?.row.id).toBe(datos.entrante);
    expect(revision?.captura).toEqual(preparada.propuesta);
    expect(preparada.conceptosSugeridos).toEqual([
      { conceptoCostoId: datos.costo, concepto: "Flete", monto: datos.importe, moneda: "USD" },
    ]);
    await validarAntesDeCrearDesdeBuzon(preparada, factura);
    expect(consultarAG06).toHaveBeenCalledTimes(2);
  });
  it.each([{ organization_id: "otra" }, { proveedor_id: "otro" }, { embarque_id: "otro" },
    { estado: "rechazada" }, { xml_path: "doc/uuid.xml" }, { archivo_path: "doc/otro.jpg" }])(
    "no abre una entrada que cambió %o", async cambio => {
      mocks.entradas.mockResolvedValue([{ ...row, ...cambio }]);
      await expect(leerPropuestaFacturaBuzon(propuesta.id, "org")).rejects.toThrow(/PDF pendiente/);
    },
  );
  it("si ya se capturó permite recuperar el acuse sin prellenar otra factura", async () => {
    vi.mocked(consultarAG06).mockResolvedValue({ ...propuesta, facturaId: uuid(8) });
    const resultado = await leerPropuestaFacturaBuzon(propuesta.id, "org");
    expect(resultado.propuesta.facturaId).toBe(uuid(8));
    expect(resultado.revision).toBeNull();
    expect(mocks.entradas).not.toHaveBeenCalled();
  });
  it.each([{ proveedor_id: "otro" }, { embarque_id: "otro" }, { fecha_emision: "2026-06-02" },
    { folio_proveedor: "otro" }, { total: 120 }, { tipo_cambio_usd: 18 }, { iva: 1 },
    { vinculosAtomicos: [] }, { vinculosAtomicos: [{ ...factura.vinculosAtomicos[0], monto: 80 }] },
    { vinculosAtomicos: [{ ...factura.vinculosAtomicos[0], concepto_costo_id: uuid(9) }] }])(
    "bloquea discrepancias al autorizar %o", async cambio => {
      await expect(validarAntesDeCrearDesdeBuzon(preparada, { ...factura, ...cambio })).rejects.toThrow();
      expect(consultarAG06).not.toHaveBeenCalled();
    },
  );
  it.each([{ version: "b".repeat(64) }, { facturaId: uuid(8) }, { estado: "vencida" as const }])(
    "bloquea propuestas obsoletas %o", async cambio => {
      vi.mocked(consultarAG06).mockResolvedValue({ ...propuesta, ...cambio });
      await expect(validarAntesDeCrearDesdeBuzon(preparada, factura)).rejects.toThrow(/cambió/);
    },
  );
  it("impide cambiar de organización durante la verificación", async () => {
    mocks.actual.mockImplementation(() => { throw new Error("Sesión modificada"); });
    await expect(validarAntesDeCrearDesdeBuzon(preparada, factura)).rejects.toThrow("Sesión modificada");
  });
});
