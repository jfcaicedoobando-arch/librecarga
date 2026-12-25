import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { construirFilasCartera, totalCartera, totalesPorBucket, type TcCorte } from "../../domain/agingCartera";
import ReportesCartera from "../ReportesCartera";

const mocks = vi.hoisted(() => ({ hook: vi.fn(), corte: vi.fn(), pdf: vi.fn(), csv: vi.fn() }));
vi.mock("../../hooks/useCarteraAging", () => ({ useCarteraAging: mocks.hook }));
vi.mock("../../hooks/useCortesCxc", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../hooks/useCortesCxc")>(),
  useCorteCxc: mocks.corte,
}));
vi.mock("../../hooks/carteraDescargas", () => ({ descargarCarteraPdf: mocks.pdf, descargarCarteraCsv: mocks.csv }));
vi.mock("@/hooks/shared/useDiaNegocio", () => ({ useDiaNegocio: () => "2026-09-30" }));

const filas = construirFilasCartera([{
  id: "fp-7", folio: "FP-000007", contraparte: "Agente marítimo Monterrey", expediente: "ELIMP00010",
  moneda: "USD", saldo: 700, tipoCambio: 17.5, fechaEmision: "2026-09-26", fechaVencimiento: "2026-09-27",
}], "2026-09-30", null);
const bloque = { titulo: "Cuentas por pagar", filas, buckets: totalesPorBucket(filas), total: totalCartera(filas) };
const vacio = { titulo: "Cuentas por cobrar", filas: [], buckets: totalesPorBucket([]), total: totalCartera([]) };
const dataScope = { userId: "user-a", organizationId: "org-a", role: "admin", generation: 1 };
const listo = { dataScope, tc: null, tcLoading: false, tcError: false, cxc: vacio, cxp: bloque, isLoading: false, isError: false, refetch: vi.fn() };

function montar() {
  return render(<MemoryRouter><TooltipProvider><ReportesCartera /></TooltipProvider></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.hook.mockReturnValue(listo);
  mocks.pdf.mockResolvedValue(undefined);
});

describe("Cartera — exportaciones completas y estados", () => {
  it("explica por qué una cartera truncada no se puede exportar", () => {
    mocks.hook.mockReturnValue({ ...listo, isError: true, truncada: true });
    montar();
    expect(screen.getByText(/alcanzó el límite de registros/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
  });

  it("muestra y exporta el mismo saldo y revisión del corte certificado", async () => {
    const fila = { id: "cxc-1", folio: "F-100", contraparte: "Corte cliente", expediente: "QA",
      moneda: "MXN", saldo: 1000, tipoCambio: 1, fechaEmision: "2026-08-20", fechaVencimiento: "2026-08-30" };
    mocks.corte.mockReturnValue({ listo: true, scope: dataScope, corte: { data: {
      estado: "certificado", id: "corte-2", revision: 2, fecha: "2026-08-31", filas: [fila], tipoCambio: null,
    } } });
    montar();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cortes mensuales de CxC" }), { button: 0 });
    const mesInput = screen.getByLabelText("Mes del corte");
    fireEvent.change(mesInput, { target: { value: "08/2026" } });
    fireEvent.blur(mesInput);
    expect(mocks.corte).toHaveBeenLastCalledWith("2026-08-31");
    expect(screen.getByText("F-100")).toBeInTheDocument();
    expect(screen.queryByText("FP-000007")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    const [fecha, bloques, scope, , revision] = mocks.csv.mock.calls[0];
    expect(bloques[0].filas).toMatchObject([{ folio: fila.folio, saldo: 1000 }]);
    expect(mocks.pdf).toHaveBeenCalledWith(fecha, expect.stringContaining("Revisión 2"), bloques, scope,
      expect.objectContaining({ revisionCorte: revision }));
  });

  it("indica periodo reabierto y bloquea sus exportaciones", () => {
    mocks.corte.mockReturnValue({ listo: true, scope: dataScope, corte: { data: { estado: "reabierto" } } });
    montar();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cortes mensuales de CxC" }), { button: 0 });
    const mesInput = screen.getByLabelText("Mes del corte");
    fireEvent.change(mesInput, { target: { value: "08/2026" } });
    fireEvent.blur(mesInput);
    expect(screen.getByText("Periodo reabierto. Pendiente de recertificación.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
  });

  it("apila títulos y resumen financiero en móvil sin ceder el ancho a las acciones", () => {
    montar();
    for (const name of ["Cuentas por cobrar", "Cuentas por pagar"]) {
      const group = screen.getByRole("heading", { name }).parentElement?.parentElement;
      expect(group).toHaveClass("flex-col", "md:flex-row");
    }
    expect(screen.getAllByText(/dif. cambiaria/)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Exportar CSV" }).parentElement).toHaveClass("flex-wrap");
  });

  it("bloquea ambos archivos y oculta valuación provisional mientras carga el TC", () => {
    mocks.hook.mockReturnValue({ ...listo, tcLoading: true, isLoading: true });
    montar();
    expect(screen.getByText(/Consultando TC DOF/)).toBeInTheDocument();
    expect(screen.queryByText(/Sin TC DOF disponible/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
    expect(screen.queryByText(/12,250\.00/)).not.toBeInTheDocument();
    expect(screen.queryByText("FP-000007")).not.toBeInTheDocument();
  });

  it("no exporta datos parciales ni muestra totales tras un error", () => {
    mocks.hook.mockReturnValue({ ...listo, tcError: true, isError: true });
    montar();
    expect(screen.getByText(/No se pudo consultar el TC DOF/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
    expect(screen.queryByText(/12,250\.00/)).not.toBeInTheDocument();
  });

  it("pasa el filtro a ambas descargas cuando el reporte está resuelto", async () => {
    montar();
    const busqueda = screen.getByRole("searchbox", { name: "Cliente, proveedor, folio o expediente" });
    fireEvent.change(busqueda, { target: { value: "FP-000007" } });
    expect(busqueda).toHaveAccessibleDescription("Saldos de coincidencias. PDF y CSV usan esta misma búsqueda.");
    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
    expect(mocks.csv).toHaveBeenCalledWith("2026-09-30", [vacio, bloque], dataScope, "FP-000007");
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledWith("2026-09-30", expect.stringContaining("Sin TC DOF disponible"), [vacio, bloque], dataScope, { busqueda: "FP-000007", sigueVigente: expect.any(Function), signal: expect.any(AbortSignal) }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeEnabled());
  });

  it("bloquea las descargas si falla una fuente de facturas aunque haya datos en caché", () => {
    mocks.hook.mockReturnValue({ ...listo, isError: true });
    montar();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
    expect(screen.queryByText("FP-000007")).not.toBeInTheDocument();
  });

  it("bloquea ambos archivos cuando las filas no tienen ámbito acreditado", () => {
    mocks.hook.mockReturnValue({ ...listo, dataScope: undefined });
    montar();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
  });

  it("un resultado vacío resuelto no habilita descargas", () => {
    mocks.hook.mockReturnValue({ ...listo, cxp: { ...vacio, titulo: "Cuentas por pagar" } });
    montar();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
  });
});

describe("Cartera: copy EUR coherente con la valuación disponible", () => {
  const tcEur: TcCorte = { usdMxn: 20, eurMxn: 22, fecha: "2026-09-30", exacto: true };

  function montarEur(tipoCambio: number, tc: TcCorte | null, fuente: "cxc" | "cxp" = "cxp") {
    const filasEur = construirFilasCartera([{
      ...filas[0], id: "eur", folio: "FACTURA-EUR", moneda: "EUR", saldo: 100, tipoCambio,
    }], "2026-09-30", tc);
    const eur = { titulo: fuente === "cxc" ? "Cuentas por cobrar" : "Cuentas por pagar", filas: filasEur, buckets: totalesPorBucket(filasEur), total: totalCartera(filasEur) };
    mocks.hook.mockReturnValue({ ...listo, tc, cxc: vacio, cxp: { ...vacio, titulo: "Cuentas por pagar" }, [fuente]: eur });
    montar();
    return eur;
  }

  it("explica la valuación EUR disponible y la limitación del histórico CxP en este reporte", async () => {
    const eur = montarEur(0, tcEur);
    const aviso = screen.getByText(/EUR se valúa al TC EUR\/MXN/);
    expect(aviso).toHaveTextContent("del corte si está disponible");
    expect(aviso).toHaveTextContent("Este reporte no utiliza TC histórico para CxP en EUR");
    expect(aviso).toHaveTextContent("cuando existe TC al corte, ambas columnas MXN usan ese valor y la diferencia es cero");
    expect(screen.queryByText(/EUR aún no se revalúan/)).not.toBeInTheDocument();
    const fila = within(screen.getByRole("row", { name: /FACTURA-EUR/ }));
    expect(fila.getAllByText(/2,200\.00/)).toHaveLength(2);
    expect(eur.filas[0]).toMatchObject({ saldo: 100, mxnHistorico: 2200, mxnCorte: 2200, diferencia: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledWith("2026-09-30", expect.any(String), [vacio, eur], dataScope, { busqueda: "", sigueVigente: expect.any(Function), signal: expect.any(AbortSignal) }));
  });

  it("muestra la revaluación EUR cuando CxC tiene histórico y TC del corte", () => {
    const eur = montarEur(20, tcEur, "cxc");
    expect(screen.getByText(/EUR se valúa/)).toHaveTextContent("del corte si está disponible");
    const fila = within(screen.getByRole("row", { name: /FACTURA-EUR/ }));
    expect(fila.getByText("MXN 2,000.00")).toBeVisible();
    expect(fila.getByText("MXN 2,200.00")).toBeVisible();
    expect(eur.filas[0]).toMatchObject({ mxnHistorico: 2000, mxnCorte: 2200, diferencia: 200 });
  });

  it("conserva el histórico disponible cuando no hay TC EUR al corte", () => {
    const eur = montarEur(20, { ...tcEur, eurMxn: null }, "cxc");
    expect(screen.getByText(/EUR se valúa/)).toHaveTextContent("Sin TC al corte se conserva el histórico disponible");
    const fila = within(screen.getByRole("row", { name: /FACTURA-EUR/ }));
    expect(fila.getAllByText(/2,000\.00/)).toHaveLength(2);
    expect(eur.filas[0]).toMatchObject({ mxnHistorico: 2000, mxnCorte: 2000, diferencia: 0 });
  });

  it.each([null, { ...tcEur, eurMxn: null }])("advierte que cero MXN no es saldo cero si falta todo TC EUR (%j)", (tc) => {
    const eur = montarEur(0, tc);
    expect(screen.getByText(/EUR se valúa/)).toHaveTextContent("sin ninguno, los ceros en MXN no significan que el saldo sea cero");
    expect(eur.filas[0]).toMatchObject({ moneda: "EUR", saldo: 100, mxnHistorico: 0, mxnCorte: 0, diferencia: 0 });
    const fila = within(screen.getByRole("row", { name: /FACTURA-EUR/ }));
    expect(fila.getByText(/100\.00/)).toBeVisible();
    expect(fila.getAllByText("MXN 0.00")).toHaveLength(3);
  });
});

