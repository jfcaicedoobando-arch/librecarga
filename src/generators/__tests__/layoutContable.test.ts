import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/features/facturacion/services", () => ({
  fetchLayoutContableData: vi.fn(),
}));
vi.mock("@/generators/exportCsv", () => ({
  exportToCsv: vi.fn(),
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyWarning: vi.fn(),
}));

import { exportarLayoutContable } from "../layoutContable";
import { fetchLayoutContableData } from "@/features/facturacion/services";
import { exportToCsv } from "@/generators/exportCsv";
import { notifyWarning } from "@/lib/ui/appFeedback";

const mockFetch = fetchLayoutContableData as ReturnType<typeof vi.fn>;
const mockExport = exportToCsv as ReturnType<typeof vi.fn>;
const mockNotifyWarning = notifyWarning as ReturnType<typeof vi.fn>;

describe("exportarLayoutContable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("llama a exportToCsv con filas mapeadas correctamente", async () => {
    mockFetch.mockResolvedValue({
      facturas: [
        {
          id: "f1",
          numero: "FAC-001",
          fecha_emision: "2024-03-01",
          subtotal: "1000",
          iva: "160",
          total: "1160",
          moneda: "MXN",
          tipo_cambio: "1",
          cliente_id: "cl1",
          cliente_nombre: "Cliente Uno",
          expediente: "EXP-001",
          referencia_bl: "BL-001",
          estado: "emitida",
        },
      ],
      rfcByClienteId: new Map([["cl1", "XAXX010101000"]]),
    });

    await exportarLayoutContable([{ id: "f1" }] as any);
    expect(mockExport).toHaveBeenCalledOnce();
    const [filename, headers, rows] = mockExport.mock.calls[0];
    expect(filename).toMatch(/layout_contable_.*\.csv/);
    expect(headers.map((h: { key: string }) => h.key)).toContain("ret_isr");
    expect(headers.map((h: { key: string }) => h.key)).toContain("ret_iva");
    expect(rows[0].folio).toBe("FAC-001");
    expect(rows[0].rfc).toBe("XAXX010101000");
    expect(rows[0].referencia_bl).toBe("BL-001");
    expect(rows[0].periodo).toBe("2024-03");
    expect(rows[0].forma_pago).toBe("");
    expect(rows[0].metodo_pago).toBe("");
    expect(rows[0].uso_cfdi).toBe("");
    expect(rows[0].ret_isr).toBe("0.00");
    expect(rows[0].ret_iva).toBe("0.00");
  });

  it("FIN-H4: usa valores persistidos, prefiere rfc_cliente snapshot y emite retenciones", async () => {
    mockFetch.mockResolvedValue({
      facturas: [
        {
          id: "f10",
          numero: "FAC-010",
          fecha_emision: "2026-04-01",
          subtotal: 1000,
          iva: 160,
          ret_isr: 12.5,
          ret_iva: 106.67,
          total: 1040.83,
          moneda: "MXN",
          tipo_cambio: 1,
          forma_pago: "03",
          metodo_pago: "PPD",
          uso_cfdi: "S01",
          rfc_cliente: "SNAP010101AAA",
          cliente_id: "cl1",
          cliente_nombre: "Cliente Snap",
          expediente: "EXP-010",
          referencia_bl: null,
          estado: "Emitida",
        },
      ],
      rfcByClienteId: new Map([["cl1", "VIVO999999ZZZ"]]),
    });

    await exportarLayoutContable([{ id: "f10" }] as any);
    const [, , rows] = mockExport.mock.calls[0];
    expect(rows[0].rfc).toBe("SNAP010101AAA");
    expect(rows[0].forma_pago).toBe("03");
    expect(rows[0].metodo_pago).toBe("PPD");
    expect(rows[0].uso_cfdi).toBe("S01");
    expect(rows[0].ret_isr).toBe("12.50");
    expect(rows[0].ret_iva).toBe("106.67");
  });

  it("maneja valores nulos y aplica defaults (tipo_cambio vacío para USD null)", async () => {
    mockFetch.mockResolvedValue({
      facturas: [
        {
          id: "f2",
          numero: "FAC-002",
          fecha_emision: null,
          subtotal: null,
          iva: null,
          total: null,
          moneda: "USD",
          tipo_cambio: null,
          cliente_id: null,
          cliente_nombre: null,
          expediente: null,
          referencia_bl: null,
          estado: "borrador",
        },
      ],
      rfcByClienteId: new Map(),
    });

    await exportarLayoutContable([{ id: "f2" }] as any);
    const [, , rows] = mockExport.mock.calls[0];
    expect(rows[0].periodo).toBe("");
    expect(rows[0].rfc).toBe("");
    expect(rows[0].razon_social).toBe("");
    expect(rows[0].subtotal).toBe("0.00");
    expect(rows[0].iva).toBe("0.00");
    expect(rows[0].total).toBe("0.00");
    // v13.821.7 — Ahora queda vacío para USD con TC null
    expect(rows[0].tipo_cambio).toBe("");
    expect(mockNotifyWarning).toHaveBeenCalled();
  });

  it("v13.821.7: maneja MXN con TC 1 correctamente", async () => {
    mockFetch.mockResolvedValue({
      facturas: [{ moneda: "MXN", tipo_cambio: 1 }],
      rfcByClienteId: new Map(),
    });
    await exportarLayoutContable([{ id: "f1" }] as any);
    const [, , rows] = mockExport.mock.calls[0];
    expect(rows[0].tipo_cambio).toBe("1.0000");
    expect(mockNotifyWarning).not.toHaveBeenCalled();
  });

  it("v13.821.7: maneja USD con TC válido correctamente", async () => {
    mockFetch.mockResolvedValue({
      facturas: [{ moneda: "USD", tipo_cambio: 18.50 }],
      rfcByClienteId: new Map(),
    });
    await exportarLayoutContable([{ id: "f1" }] as any);
    const [, , rows] = mockExport.mock.calls[0];
    expect(rows[0].tipo_cambio).toBe("18.5000");
    expect(mockNotifyWarning).not.toHaveBeenCalled();
  });

  it("v13.821.7: deja vacío USD con TC 1 y notifica advertencia", async () => {
    mockFetch.mockResolvedValue({
      facturas: [{ moneda: "USD", tipo_cambio: 1 }],
      rfcByClienteId: new Map(),
    });
    await exportarLayoutContable([{ id: "f1" }] as any);
    const [, , rows] = mockExport.mock.calls[0];
    expect(rows[0].tipo_cambio).toBe("");
    expect(mockNotifyWarning).toHaveBeenCalled();
  });

  it("no llama a exportToCsv si la lista de facturas está vacía", async () => {
    await exportarLayoutContable([]);
    expect(mockExport).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
