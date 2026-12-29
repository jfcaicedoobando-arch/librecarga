import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import type { FacturaEntranteRow } from "@/features/cxp/services";
import CxpBuzonEntrantes from "../../routes/CxpBuzonEntrantes";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return { ...createSupabaseMock(), guardar: vi.fn(), entrada: {
    id: "doc", embarque_id: "embarque", proveedor_id: "prov", nombre_archivo: "invoice.pdf",
    archivo_path: "doc/invoice.pdf", estado: "por_capturar", created_at: "2025-03-07T15:00:00Z",
    monto_declarado: 145, moneda_declarada: "USD", nota: "Archivo entregado",
    embarques: { expediente: "EXP-001" }, proveedores: { nombre: "Agente demo", origen_proveedor: "Extranjero" },
  } };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/features/cxp/hooks", async () => ({
  ...await import("@/features/cxp/hooks/useFacturasVinculablesEntrante"),
  useFacturasEntrantesPendientes: () => ({ data: [mock.entrada] }),
  useFacturasEntrantesPorEstado: () => ({ data: [] }),
  useCapturarFacturaEntrante: () => ({ mutateAsync: mock.guardar }),
  useRechazarFacturaEntrante: () => ({}), useReactivarFacturaEntrante: () => ({}),
}));
vi.mock("@/features/cxp/services", () => import("@/features/cxp/services/facturasVinculablesEntrante"));
vi.mock("@/features/cxp", () => ({ CorregirDatosEntranteDialog: () => null, DialogNuevaFacturaProveedor: () => null }));
vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn(), useCargaExpirada: () => false }));
vi.mock("@/components/shared/PageHeader", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/components/shared/PageContainer", () => ({ PageContainer: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canCapturarFacturaProveedor: true }) }));
vi.mock("@/hooks/shared/useTabsParam", () => ({ useTabsParam: () => ({ activeTab: "pendientes", setActiveTab: vi.fn() }) }));
vi.mock("../PreviaFacturaEntranteSheet", () => ({ PreviaFacturaEntranteSheet: () => null }));
vi.mock("../RechazarFacturaEntranteDialog", () => ({ RechazarFacturaEntranteDialog: () => null }));
vi.mock("../PropuestaFacturaBuzon", () => ({ PropuestaFacturaBuzon: () => null }));
vi.mock("../FacturasEntrantesLista", () => ({
  FacturasEntrantesLista: ({ rows, onCapturar }: { rows: FacturaEntranteRow[]; onCapturar: (row: FacturaEntranteRow) => void }) =>
    rows.map(row => <button key={row.id} onClick={() => onCapturar(row)}>Vincular {row.nombre_archivo}</button>),
}));

const mostrar = () => render(<MemoryRouter><CxpBuzonEntrantes /></MemoryRouter>, { wrapper: createWrapper() });
const boton = (name: string | RegExp) => screen.getByRole("button", { name });
beforeEach(() => { mock.resetResults(); mock.guardar.mockClear(); });

describe("Buzón de compras", () => {
  it("filtra por antigüedad, sin XML, nota e importe y mantiene un contador único", () => {
    mostrar();
    expect(screen.getAllByText("1 de 1 documento")).toHaveLength(1);
    fireEvent.click(boton(/3\+ días/));
    expect(boton(/3\+ días/)).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(boton(/Sin XML CFDI/));
    expect(screen.getByText("0 de 1 documento")).toBeVisible();
    fireEvent.click(boton("Con nota"));
    expect(boton("Con nota")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1 de 1 documento")).toBeVisible();
    fireEvent.click(boton("Sin importe"));
    expect(screen.getByText("0 de 1 documento")).toBeVisible();
    fireEvent.click(boton("Sin importe"));
    expect(boton(/Por capturar/)).toHaveAttribute("aria-pressed", "true");
  });

  it("vincula una existente del mismo proveedor y expediente después de confirmar", async () => {
    mock.setTableResult("proveedor_facturas", { data: [{
      id: "f1", folio_interno: "FP-DEMO", folio_proveedor: "DN-210", proveedor_nombre: "Agente demo",
      moneda: "USD", total: 145, fecha_emision: "2025-03-04", estado: "Vigente",
    }], error: null });
    mostrar();
    fireEvent.click(boton("Vincular invoice.pdf"));
    const selector = await screen.findByRole("combobox", { name: "Selecciona la factura capturada" });
    expect(mock.tableCalls[0].opArgs).toEqual(expect.arrayContaining([["embarque_id", "embarque"], ["proveedor_id", "prov"]]));
    expect(screen.getByText(/Solo se muestran facturas vigentes de Agente demo en EXP-001/)).toBeVisible();
    expect(boton("Marcar como capturada")).toBeDisabled();
    fireEvent.keyDown(selector, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: /FP-DEMO · DN-210/ }));
    expect(mock.guardar).not.toHaveBeenCalled();
    fireEvent.click(boton("Marcar como capturada"));
    await waitFor(() => expect(mock.guardar).toHaveBeenCalledExactlyOnceWith({ id: "doc", facturaId: "f1" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("si no hay candidatas indica revisar la asignación antes de crear otro documento", async () => {
    mostrar();
    fireEvent.click(boton("Vincular invoice.pdf"));
    expect(await screen.findByText(/No hay facturas vigentes de Agente demo en EXP-001/)).toBeVisible();
    expect(screen.getByText(/revisa la asignación antes de capturar de nuevo/)).toBeVisible();
    expect(boton("Marcar como capturada")).toBeDisabled();
    fireEvent.click(boton("Cancelar"));
    expect(mock.guardar).not.toHaveBeenCalled();
  });
});
