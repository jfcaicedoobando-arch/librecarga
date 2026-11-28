/**
 * Tests del controller hook `useNuevaFacturaProveedorForm`.
 * Cubre: cambios de campos, recálculo de vencimiento, total, validación,
 * handler de proveedor (limpia vínculos), toggleVinculo, submit happy,
 * submit con error duplicado UUID, y handleCfdiParsed con proveedor desconocido.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { createWrapper } from "@/test/utils/queryWrapper";
import type { CfdiParsedResponse } from "@/features/cxp/services";

const mutateAsync = vi.fn();
const findProveedor = vi.fn();
const subirArchivos = vi.fn();
const insertarConceptos = vi.fn();
const vincular = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();
const toastWarning = vi.fn();

// Aislamiento explícito: cualquier I/O no previsto falla localmente, nunca usa .env.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(() => { throw new Error("Supabase I/O no simulado en este test"); }),
    rpc: vi.fn(() => { throw new Error("Supabase RPC no simulado en este test"); }) },
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...a: unknown[]) => toastSuccess(...a),
    error: (...a: unknown[]) => toastError(...a),
    warning: (...a: unknown[]) => toastWarning(...a),
  },
}));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u-1" } }),
}));
vi.mock("@/hooks/shared", () => ({
  useOrgFilter: () => ({ organizationId: "org-1" }),
}));
vi.mock("@/features/proveedor/services", () => ({
  findProveedorByRfcEnOrg: (...a: unknown[]) => findProveedor(...a),
}));
vi.mock("@/features/cxp/services", () => ({
  insertarConceptosCfdi: (...a: unknown[]) => insertarConceptos(...a),
  subirArchivosCfdiFactura: (...a: unknown[]) => subirArchivos(...a),
  vincularFacturaAConceptos: (...a: unknown[]) => vincular(...a),
  existeFacturaDuplicada: vi.fn().mockResolvedValue(false),
  validarCuadreCfdi: vi.fn().mockReturnValue({ ok: true, errores: [] }),
}));
vi.mock("../useFacturaProveedorMutations", () => ({
  useCrearFacturaProveedor: () => ({ mutateAsync, isPending: false }),
}));

import { useNuevaFacturaProveedorForm } from "../useNuevaFacturaProveedorForm";

beforeEach(() => {
  vi.clearAllMocks();
  mutateAsync.mockResolvedValue({ id: "fact-1" });
  subirArchivos.mockResolvedValue(undefined);
  insertarConceptos.mockResolvedValue(1);
  vincular.mockResolvedValue({ liquidados: [] });
});

describe("useNuevaFacturaProveedorForm", () => {
  it("handleChange recalcula vencimiento al cambiar diasCredito", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => result.current.handleChange("emision", "2026-01-01"));
    act(() => result.current.handleChange("diasCredito", 15));
    expect(result.current.values.vencimiento).toBe("2026-01-16");
  });

  it("total = subtotal + iva − retenciones", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => {
      result.current.handleChange("subtotal", "1000");
      result.current.handleChange("iva", "160");
      result.current.handleChange("retenciones", "100");
    });
    expect(result.current.total).toBe(1060);
  });

  it("handleProveedor limpia los vínculos previos", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => result.current.toggleVinculo(
      { id: "c1", embarque_id: "e1", concepto: "Flete", monto: 500, moneda: "MXN",
        embarque_expediente: "ELNAC1", fecha_vencimiento: null },
      true,
    ));
    expect(Object.keys(result.current.vinculos)).toEqual(["c1"]);
    act(() => result.current.handleProveedor("p1", "Nuevo Prov"));
    expect(result.current.values.provId).toBe("p1");
    expect(result.current.vinculos).toEqual({});
  });

  // v13.315.8 (QW2) — al seleccionar proveedor con dias_credito, se hereda al form.
  it("handleProveedor hereda dias_credito del proveedor y recalcula vencimiento", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    const emisionInicial = result.current.values.emision;
    act(() => result.current.handleProveedor("p1", "ACME 15", 15));
    expect(result.current.values.diasCredito).toBe(15);
    // vencimiento = emision + 15 días
    const [y, m, d] = emisionInicial.split("-").map(Number);
    const esperado = new Date(Date.UTC(y, m - 1, d));
    esperado.setUTCDate(esperado.getUTCDate() + 15);
    const iso = esperado.toISOString().slice(0, 10);
    expect(result.current.values.vencimiento).toBe(iso);
  });

  it("handleProveedor sin dias_credito conserva el valor previo del form", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    // El default de initialValues es 30; seleccionamos proveedor SIN dias_credito.
    act(() => result.current.handleProveedor("p2", "Sin configurar"));
    expect(result.current.values.diasCredito).toBe(30);
  });

  it("handleProveedor con 0 días significa contado y vence en la emisión", () => {
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(vi.fn()), { wrapper: createWrapper() });
    act(() => result.current.handleProveedor("p1", "Crédito 15 días", 15));
    act(() => result.current.handleProveedor("p2", "Contado", 0));
    expect(result.current.values.diasCredito).toBe(0);
    expect(result.current.values.vencimiento).toBe(result.current.values.emision);
  });


  it("submit con validación fallida no llama mutateAsync y muestra toast", async () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    await act(async () => { await result.current.submit(); });
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("Revisa los campos marcados", expect.anything());
    expect(result.current.errors.provId).toMatch(/proveedor/i);
  });


  // Q-02: sin conceptos el submit se bloquea; helper para capturar una partida
  // manual que cuadre con el subtotal.
  function capturarConcepto(result: { current: ReturnType<typeof useNuevaFacturaProveedorForm> }, importe: number) {
    act(() => result.current.conceptosManuales.agregar());
    const key = result.current.conceptosManuales.conceptos[0].key;
    act(() => {
      result.current.conceptosManuales.actualizar(key, "descripcion", "Servicio");
      result.current.conceptosManuales.actualizar(key, "importe", importe);
    });
  }

  it("submit happy path llama mutateAsync con payload correcto y resetea", async () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => {
      result.current.handleProveedor("p1", "ACME");
      result.current.handleChange("folio", "F-001");
      result.current.handleChange("subtotal", "1000");
      result.current.handleChange("iva", "160");
      result.current.handleChange("categoriaId", "cat-1");
    });
    capturarConcepto(result, 1000);
    await act(async () => { await result.current.submit(); });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    const payload = mutateAsync.mock.calls[0][0];
    expect(payload).toMatchObject({
      proveedor_id: "p1", folio_proveedor: "F-001",
      subtotal: 1000, iva: 160, total: 1160, created_by: "u-1",
    });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(result.current.values.folio).toBe("");
  });

  it("reintenta los conceptos sobre la factura guardada y sólo entonces cierra el formulario", async () => {
    insertarConceptos.mockRejectedValueOnce(new Error("falló la persistencia"));
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => {
      result.current.handleProveedor("p1", "ACME");
      result.current.handleChange("folio", "F-REINTENTO");
      result.current.handleChange("subtotal", "1000");
      result.current.handleChange("iva", "160");
      result.current.handleChange("categoriaId", "cat-1");
    });
    capturarConcepto(result, 1000);
    await act(async () => { await result.current.submit(); });
    expect(result.current.capturaPendiente?.facturaId).toBe("fact-1");
    expect(result.current.capturaPendiente?.pendientes()).toEqual(["conceptos"]);
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => { await result.current.submit(); });
    expect(mutateAsync).toHaveBeenCalledOnce();
    expect(insertarConceptos).toHaveBeenCalledTimes(2);
    expect(insertarConceptos).toHaveBeenLastCalledWith(expect.objectContaining({ facturaId: "fact-1", idempotente: true }));
    expect(onDone).toHaveBeenCalledExactlyOnceWith("fact-1");
  });

  it("submit con error UUID duplicado muestra mensaje específico", async () => {
    mutateAsync.mockRejectedValueOnce({ code: "23505", message: "uuid_fiscal dup" });
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => {
      result.current.handleProveedor("p1", "ACME");
      result.current.handleChange("folio", "F-1");
      result.current.handleChange("subtotal", "100");
      result.current.handleChange("categoriaId", "cat-1");
    });
    capturarConcepto(result, 100);
    await act(async () => { await result.current.submit(); });
    // v13.343.1 — el copy pasó a "Este CFDI ya está capturado" (detección temprana de duplicados).
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/CFDI ya está capturado/i), expect.anything());
    expect(onDone).not.toHaveBeenCalled();
  });

  it("handleCfdiParsed sin proveedor encontrado dispara askCrearProv", async () => {
    findProveedor.mockResolvedValueOnce(null);
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    const xml = new File(["<x/>"], "f.xml", { type: "text/xml" });
    await act(async () => {
      await result.current.handleCfdiParsed(
        {
          cfdi: { uuid: "U-1", moneda: "MXN", serie: "A", folio: "100", fecha: "2026-02-01", tipo_cambio: 1, subtotal: 100, iva_trasladado: 16, retenciones: 0, conceptos: [{ descripcion: "Servicio", cantidad: 1, importe: 100, iva: 16, ieps: 0 }], emisor: { rfc: "XAXX010101000", nombre: "Otro SA" } },
          ai: { categoria_id: null, notas: null },
        } as never,
        { xml, pdf: null },
      );
    });
    await waitFor(() => expect(result.current.askCrearProv).toEqual({ rfc: "XAXX010101000", nombre: "Otro SA" }));
    expect(result.current.pendingCfdi?.uuid).toBe("U-1");
    expect(result.current.values.folio).toBe("A-100");
  });

  it("sincroniza el subtotal al editar conceptos detectados desde PDF con IA", async () => {
    findProveedor.mockResolvedValueOnce({ id: "p1", nombre: "Proveedor IA" });
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(vi.fn()), { wrapper: createWrapper() });
    const pdf = new File(["pdf"], "factura.pdf", { type: "application/pdf" });

    await act(async () => {
      await result.current.handlePdfIaParsed({
        cfdi: {
          uuid: "", moneda: "MXN", serie: null, folio: "IA-1", fecha: "2026-09-07",
          tipo_cambio: 1, subtotal: 250, iva_trasladado: 40, retenciones: 0,
          emisor: { rfc: "XAXX010101000", nombre: "Proveedor IA" },
          conceptos: [
            { descripcion: "Flete", cantidad: 2, importe: 100, iva: 32, ieps: 0 },
            { descripcion: "Maniobras", cantidad: 1, importe: 50, iva: 8, ieps: 0 },
          ],
        },
        ai: { categoria_id: null, notas: null },
      } as never, { pdf });
    });

    act(() => result.current.editarConceptoIa(0, { importe: 125, cantidad: 3 }));
    expect(result.current.values.subtotal).toBe("425");
  });

  it("sincroniza el subtotal al eliminar un concepto detectado desde PDF con IA", async () => {
    findProveedor.mockResolvedValueOnce({ id: "p1", nombre: "Proveedor IA" });
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(vi.fn()), { wrapper: createWrapper() });
    const pdf = new File(["pdf"], "factura.pdf", { type: "application/pdf" });

    await act(async () => {
      await result.current.handlePdfIaParsed({
        cfdi: {
          uuid: "", moneda: "MXN", serie: null, folio: "IA-2", fecha: "2026-09-07",
          tipo_cambio: 1, subtotal: 250, iva_trasladado: 40, retenciones: 0,
          emisor: { rfc: "XAXX010101000", nombre: "Proveedor IA" },
          conceptos: [
            { descripcion: "Flete", cantidad: 2, importe: 100, iva: 32, ieps: 0 },
            { descripcion: "Maniobras", cantidad: 1, importe: 50, iva: 8, ieps: 0 },
          ],
        },
        ai: { categoria_id: null, notas: null },
      } as never, { pdf });
    });

    act(() => result.current.eliminarConceptoIa(1));
    expect(result.current.values.subtotal).toBe("200");
  });
});

describe("useNuevaFacturaProveedorForm · conceptos manuales (Q-02)", () => {
  it("adopta totales manuales bajo acción y conserva validación de cuadre posterior", async () => {
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(vi.fn()), { wrapper: createWrapper() });
    act(() => {
      result.current.handleProveedor("p1", "ACME");
      result.current.handleChange("folio", "MANUAL-31");
      result.current.handleChange("categoriaId", "cat-1");
      result.current.conceptosManuales.reemplazar([{ descripcion: "Servicio", cantidad: 1, importe: 100, iva: 16, ieps: 0 }]);
    });
    expect(result.current.values.subtotal).toBe("");
    act(() => result.current.totalesManuales.aplicar());
    expect(result.current.total).toBe(116);
    expect(result.current.cuadreManual.puedeAprobar).toBe(true);
    const key = result.current.conceptosManuales.conceptos[0].key;
    act(() => result.current.conceptosManuales.actualizar(key, "importe", 200));
    expect(result.current.total).toBe(116);
    expect(result.current.totalesManuales.difiere).toBe(true);
    await act(async () => { await result.current.submit(); });
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("la carga XML protege cifras importadas aunque queden conceptos manuales previos", async () => {
    findProveedor.mockResolvedValueOnce(null);
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(vi.fn()), { wrapper: createWrapper() });
    act(() => result.current.conceptosManuales.reemplazar([{ descripcion: "Previo", cantidad: 1, importe: 100, iva: 16, ieps: 0 }]));
    const parsed: CfdiParsedResponse = {
      cfdi: { uuid: "XML-31", serie: "A", folio: "31", fecha: "2026-10-03", moneda: "MXN",
        tipo_cambio: 1, subtotal: 500, total: 570, iva_trasladado: 80, ieps_trasladado: 0, retenciones: 10,
        tipo_comprobante: "I", emisor: { rfc: "XAXX010101000", nombre: "Proveedor XML", regimen: "601" },
        receptor: { rfc: "XAXX010101000", nombre: "Prueba" },
        conceptos: [{ descripcion: "Del XML", cantidad: 1, importe: 500, iva: 80, ieps: 0 }] },
      ai: { categoria_id: null, notas: "" },
    };
    await act(async () => { await result.current.handleCfdiParsed(parsed, { xml: new File(["xml"], "prueba.xml"), pdf: null }); });
    act(() => result.current.totalesManuales.aplicar());
    expect(result.current.totalesManuales.visible).toBe(false);
    expect(result.current.values).toMatchObject({ subtotal: "500", iva: "80", retenciones: "10" });
    expect(result.current.total).toBe(570);
  });

  it("bloquea el submit sin conceptos y sin vínculos", async () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => {
      result.current.handleProveedor("p1", "ACME");
      result.current.handleChange("folio", "F-9");
      result.current.handleChange("subtotal", "500");
      result.current.handleChange("categoriaId", "cat-1");
    });
    await act(async () => { await result.current.submit(); });
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/conceptos/i), expect.anything());
  });

  it("bloquea el submit si los conceptos no cuadran con el subtotal", async () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useNuevaFacturaProveedorForm(onDone), { wrapper: createWrapper() });
    act(() => {
      result.current.handleProveedor("p1", "ACME");
      result.current.handleChange("folio", "F-9");
      result.current.handleChange("subtotal", "500");
      result.current.handleChange("categoriaId", "cat-1");
    });
    act(() => result.current.conceptosManuales.agregar());
    const key = result.current.conceptosManuales.conceptos[0].key;
    act(() => result.current.conceptosManuales.actualizar(key, "importe", 300));
    await act(async () => { await result.current.submit(); });
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/no cuadran/i), expect.anything());
  });
});
