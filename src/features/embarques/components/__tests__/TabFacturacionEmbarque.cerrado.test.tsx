vi.mock("@/features/embarques/hooks/useAbrirRefacturacion", () => ({ useAbrirRefacturacion: () => undefined }));
/**
 * v13.334.8 — Un embarque Cerrado bloquea la edición de conceptos a nivel BD.
 * La UI no debe ofrecer acciones de facturación que fallarían con error 23514.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { TabFacturacionEmbarque } from "../TabFacturacionEmbarque";
import type { Tables } from "@/types/db";

vi.mock("@/features/catalogos/hooks", () => ({ useTasaIVA: () => 0.16 }));
vi.mock("@/features/cliente/hooks/useClienteAutorizacion", () => ({
  useClienteAutorizacion: () => ({
    autorizacion: { requiereAutorizacionProforma: true },
  }),
}));
vi.mock("@/features/embarques/hooks", () => ({
  useEmbarqueConceptosVenta: () => ({
    data: [{ id: "c1", estado_facturacion: "pendiente", proforma_id: null }],
  }),
  useContenedoresEmbarque: () => ({ data: [] }),
  useProformasEmbarque: () => ({ data: [] }),
  useEliminarProforma: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDescargarProformaPdf: () => ({ descargar: vi.fn() }),
}));
vi.mock("@/features/embarques/hooks/useFocusSection", () => ({
  useFocusSection: () => ({ registerRef: () => undefined }),
}));
vi.mock("../facturacion/ResumenConceptosVenta", () => ({
  ResumenConceptosVenta: ({ canEdit }: { canEdit: boolean }) => (
    <div data-testid="resumen">{String(canEdit)}</div>
  ),
}));
vi.mock("../facturacion/HistorialProformas", () => ({
  HistorialProformas: ({ canEdit }: { canEdit: boolean }) => (
    <div data-testid="historial">{String(canEdit)}</div>
  ),
}));
vi.mock("../facturacion/HistorialFacturas", () => ({ HistorialFacturas: () => null }));
vi.mock("../DialogGenerarProforma", () => ({ DialogGenerarProforma: () => null }));
vi.mock("../facturacion/DialogEliminarProforma", () => ({ DialogEliminarProforma: () => null }));

// v13.823.278 — el permiso específico de proformas se controla en la prueba.
const permisos = { canEditarProforma: true, role: "contador" as string };
vi.mock("@/hooks/shared", () => ({ usePermissions: () => permisos }));

const embarqueBase = { id: "e1", estado: "En Tránsito" } as unknown as Tables<"embarques">;

describe("TabFacturacionEmbarque — embarque cerrado", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permisos.canEditarProforma = true;
    permisos.role = "contador";
  });

  it("permite editar cuando el embarque no está cerrado", () => {
    render(<TabFacturacionEmbarque facturas={[]} canEdit embarque={embarqueBase} />);
    expect(screen.getByTestId("resumen")).toHaveTextContent("true");
    expect(screen.getByTestId("historial")).toHaveTextContent("true");
    expect(screen.queryByText("Embarque cerrado")).toBeNull();
    expect(screen.getByText("Generar proforma")).toBeInTheDocument();
  });

  it("conserva el historial y no permite generar proformas de un embarque cancelado", () => {
    render(<TabFacturacionEmbarque facturas={[]} canEdit embarque={{ ...embarqueBase, estado: "Cancelado" }} />);
    expect(screen.getByTestId("resumen")).toHaveTextContent("false");
    expect(screen.getByTestId("historial")).toHaveTextContent("false");
    expect(screen.queryByText("Generar proforma")).toBeNull();
  });

  it("bloquea la edición y muestra aviso cuando el embarque está Cerrado", () => {
    render(
      <TabFacturacionEmbarque
        facturas={[]}
        canEdit
        embarque={{ ...embarqueBase, estado: "Cerrado" } as Tables<"embarques">}
      />,
    );
    expect(screen.getByTestId("resumen")).toHaveTextContent("false");
    expect(screen.getByTestId("historial")).toHaveTextContent("false");
    expect(screen.getByText("Embarque cerrado")).toBeInTheDocument();
    expect(screen.queryByText("Generar proforma")).toBeNull();
  });

  /**
   * v13.823.278 — vendedor y gerente comercial pueden ver el embarque
   * (OPERATIONS) pero son sólo lectura en proformas (PROFORMAS_ESCRITURA).
   */
  it("sin permiso de proformas no ofrece generar ni eliminar", () => {
    permisos.canEditarProforma = false;
    render(<TabFacturacionEmbarque facturas={[]} canEdit embarque={embarqueBase} />);
    expect(screen.getByTestId("resumen")).toHaveTextContent("false");
    expect(screen.getByTestId("historial")).toHaveTextContent("false");
    expect(screen.queryByText("Generar proforma")).toBeNull();
  });

  it("con permiso de proformas (contador/operador) sí ofrece generar", () => {
    permisos.canEditarProforma = true;
    render(<TabFacturacionEmbarque facturas={[]} canEdit embarque={embarqueBase} />);
    expect(screen.getByText("Generar proforma")).toBeInTheDocument();
  });

  it("oculta el botón 'Ver facturas' para coordinador_logistico aunque existan facturas", () => {
    permisos.role = "coordinador_logistico";
    render(
      <TabFacturacionEmbarque
        facturas={[{ id: "f1", numero: "F-1", total: 100, moneda: "MXN", fecha_emision: "2026-01-01", estado: "Emitida" }]}
        canEdit
        embarque={embarqueBase}
      />,
    );
    expect(screen.queryByText("Ver facturas")).toBeNull();
  });

  it("muestra el botón 'Ver facturas' para contador cuando existen facturas", () => {
    permisos.role = "contador";
    render(
      <TabFacturacionEmbarque
        facturas={[{ id: "f1", numero: "F-1", total: 100, moneda: "MXN", fecha_emision: "2026-01-01", estado: "Emitida" }]}
        canEdit
        embarque={embarqueBase}
      />,
    );
    expect(screen.getByText("Ver facturas")).toBeInTheDocument();
  });
});
