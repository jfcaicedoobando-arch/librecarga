import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  descargarBlob: vi.fn(),
  notifyWarning: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
  emisor: vi.fn(),
  pdf: vi.fn(),
}));
const { descargarBlob, notifyWarning, notifySuccess, notifyError } = h;

vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: h.descargarBlob }));
vi.mock("@/pdf/emisor", () => ({ cargarEmisorEntidad: h.emisor }));
vi.mock("@/pdf/render/descargarPdf", () => ({ descargarPdf: h.pdf }));
vi.mock("@/pdf/documents/EstadoCuentaProveedorDocument", () => ({ EstadoCuentaProveedorDocument: () => null }));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyWarning: h.notifyWarning,
  notifySuccess: h.notifySuccess,
  notifyError: h.notifyError,
}));

import {
  descargarEstadoCuentaCsv,
  descargarEstadoCuentaPdf,
  type DatosEstadoCuenta,
} from "@/features/proveedor/hooks/estadoCuentaDescargas";
import type { MovimientoConSaldo } from "@/features/proveedor/domain/movimientosProveedor";

const movimiento: MovimientoConSaldo = {
  fecha: "2026-01-10",
  tipo: "Factura",
  ref_id: "f1",
  folio: "FP-000001",
  referencia: null,
  expediente: "ELIMP00001",
  embarque_id: null,
  moneda: "USD",
  cargo: 1000,
  abono: 0,
  detalle: null,
  saldo: 1000,
};

const datos = (movs: MovimientoConSaldo[]): DatosEstadoCuenta => ({
  proveedorId: "proveedor-a",
  proveedorNombre: "HK LS Limited",
  rfc: "TE25126564",
  desde: "2026-01-01",
  hasta: "2026-01-31",
  movimientos: movs,
  aging: [],
  saldos: [{ moneda: "USD", cargos: 1000, abonos: 0, saldo: 1000 }],
});

beforeEach(() => {
  vi.clearAllMocks();
  h.emisor.mockResolvedValue({ organizacionNombre: "Comercial A", razonSocial: "Empresa", rfc: "" });
});

describe("descargarEstadoCuentaCsv", () => {
  it("el PDF conserva el proveedor del snapshot y solicita su identidad verificada", async () => {
    await descargarEstadoCuentaPdf(datos([movimiento]));
    expect(h.emisor).toHaveBeenCalledWith("proveedores", "proveedor-a");
    expect(h.pdf.mock.calls[0][0].props.emisor.organizacionNombre).toBe("Comercial A");
    expect(h.pdf.mock.calls[0][0].props.movimientos).toHaveLength(1);
  });
  it("avisa y no descarga cuando el periodo no tiene movimientos", () => {
    descargarEstadoCuentaCsv(datos([]));
    expect(descargarBlob).not.toHaveBeenCalled();
    expect(notifyWarning).toHaveBeenCalled();
  });

  it("descarga aunque no haya movimientos cuando la antigüedad tiene saldo (R3P-11)", () => {
    const soloAging: DatosEstadoCuenta = {
      ...datos([]),
      aging: [
        {
          moneda: "MXN",
          buckets: { Vigente: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 5000 },
          conteo: 1,
          total: 5000,
          vencido: 5000,
        },
      ],
    };
    descargarEstadoCuentaCsv(soloAging);
    expect(descargarBlob).toHaveBeenCalledTimes(1);
    expect(notifyWarning).not.toHaveBeenCalled();
    expect(notifySuccess).toHaveBeenCalled();
  });

  it("descarga sin movimientos cuando la antigüedad es negativa (saldo a favor)", () => {
    const agingNegativo: DatosEstadoCuenta = {
      ...datos([]),
      aging: [
        {
          moneda: "MXN",
          buckets: { Vigente: -120, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 },
          conteo: 1,
          total: -120,
          vencido: 0,
        },
      ],
    };
    descargarEstadoCuentaCsv(agingNegativo);
    expect(descargarBlob).toHaveBeenCalledTimes(1);
    expect(notifyWarning).not.toHaveBeenCalled();
    expect(notifySuccess).toHaveBeenCalled();
  });

  it.each([4146.1, -12.34])("exporta apertura %s sin movimientos ni aging (AUD113)", async (saldo) => {
    descargarEstadoCuentaCsv({ ...datos([]), saldoApertura: [{ moneda: "EUR", saldo }] });
    expect(descargarBlob).toHaveBeenCalledTimes(1);
    const [blob] = descargarBlob.mock.calls[0] as [Blob];
    const texto = await new Promise<string>((resolve) => {
      const lector = new FileReader();
      lector.onload = () => resolve(String(lector.result));
      lector.readAsText(blob);
    });
    expect(texto).toContain("Saldo inicial del periodo");
    expect(texto).toContain(`Antes del 2026-01-01,EUR,${saldo.toFixed(2)}`);
    expect(notifyWarning).not.toHaveBeenCalled();
    expect(notifySuccess).toHaveBeenCalledWith(undefined, expect.objectContaining({
      description: "Saldos sin movimientos en el periodo",
    }));
  });

  it("no crea un archivo vacío si la apertura tampoco tiene saldo", () => {
    descargarEstadoCuentaCsv({ ...datos([]), saldoApertura: [{ moneda: "EUR", saldo: 0 }] });
    expect(descargarBlob).not.toHaveBeenCalled();
    expect(notifyWarning).toHaveBeenCalled();
  });

  it("descarga un CSV con BOM y nombre de archivo derivado del proveedor", () => {
    descargarEstadoCuentaCsv(datos([movimiento]));
    expect(descargarBlob).toHaveBeenCalledTimes(1);
    const [blob, nombre] = descargarBlob.mock.calls[0];
    expect(nombre).toBe("estado-cuenta-hk-ls-limited-2026-01-31.csv");
    expect(blob.type).toContain("text/csv");
    expect(notifySuccess).toHaveBeenCalled();
    expect(notifyError).not.toHaveBeenCalled();
  });

  it("reporta el error sin lanzar si falla la descarga", () => {
    descargarBlob.mockImplementationOnce(() => {
      throw new Error("sin permiso");
    });
    expect(() => descargarEstadoCuentaCsv(datos([movimiento]))).not.toThrow();
    expect(notifyError).toHaveBeenCalled();
  });
});
