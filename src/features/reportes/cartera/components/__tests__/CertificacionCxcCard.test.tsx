import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CertificacionCxcCard } from "../CertificacionCxcCard";

const hook = vi.hoisted(() => ({
  permitido: true,
  aperturaRefetch: vi.fn(),
  previewRefetch: vi.fn(),
  mutate: vi.fn(),
  apertura: {} as Record<string, unknown>,
  preview: {} as Record<string, unknown>,
  guardar: {} as Record<string, unknown>,
}));

vi.mock("@/hooks/shared/useDiaNegocio", () => ({ useDiaNegocio: () => "2026-10-15" }));
vi.mock("../../hooks/useCortesCxc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useCortesCxc")>()),
  useCertificarCorteCxc: () => ({
    permitido: hook.permitido,
    apertura: hook.apertura,
    preview: hook.preview,
    guardar: hook.guardar,
  }),
}));

describe("CertificacionCxcCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hook.permitido = true;
    hook.apertura = {
      isPending: false,
      isError: false,
      isSuccess: true,
      isFetching: false,
      data: "2026-08-31",
      refetch: hook.aperturaRefetch,
    };
    hook.preview = {
      isFetching: false,
      isError: false,
      isSuccess: false,
      error: null,
      data: undefined,
      refetch: hook.previewRefetch,
    };
    hook.guardar = { isPending: false, mutate: hook.mutate };
  });

  it("permite reintentar cuando falla la consulta de apertura", () => {
    hook.apertura = { ...hook.apertura, isError: true, isSuccess: false, data: undefined };
    render(<CertificacionCxcCard />);

    expect(screen.getByText("No se pudo consultar la apertura conciliada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(hook.aperturaRefetch).toHaveBeenCalledOnce();
  });

  it("selecciona un mes, muestra error de preview con reintento y limpia evidencia", () => {
    hook.preview = { ...hook.preview, isError: true, error: new Error("error preview") };
    render(<CertificacionCxcCard />);

    const evidencia = screen.getByLabelText("Referencia de conciliación");
    fireEvent.change(evidencia, { target: { value: "Conciliacion inicial 123" } });
    const mes = screen.getByLabelText("Mes a certificar");
    fireEvent.change(mes, { target: { value: "09/2026" } });
    fireEvent.blur(mes);

    expect(evidencia).toHaveValue("");
    expect(screen.getByText("No se pudo calcular el saldo al corte")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(hook.previewRefetch).toHaveBeenCalledOnce();
  });

  it("muestra totales agrupados por moneda y detalle por factura cuando preview tiene éxito", () => {
    hook.preview = {
      ...hook.preview,
      isSuccess: true,
      data: {
        fingerprint: "fp-1",
        filas: [
          { id: "1", folio: "F-1", contraparte: "Cliente A", moneda: "MXN", saldo: 1000 },
          { id: "2", folio: "F-2", contraparte: "Cliente B", moneda: "USD", saldo: 250 },
        ],
      },
    };
    render(<CertificacionCxcCard />);

    const mes = screen.getByLabelText("Mes a certificar");
    fireEvent.change(mes, { target: { value: "09/2026" } });
    fireEvent.blur(mes);

    expect(screen.getByText(/facturas con saldo al/)).toHaveTextContent("2 facturas con saldo al 30/09/2026");
    expect(screen.getByText("MXN 1,000.00")).toBeInTheDocument();
    expect(screen.getByText("USD 250.00")).toBeInTheDocument();
    expect(screen.getByText("Ver saldo por factura")).toBeInTheDocument();
  });
});
