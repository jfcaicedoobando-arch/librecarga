import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CapturarTcEmbarque } from "../CapturarTcEmbarque";

const mocks = vi.hoisted(() => ({ tcEmbarque: vi.fn() }));

vi.mock("../../services/tcEmbarque", () => ({ tcEmbarque: mocks.tcEmbarque }));
vi.mock("../wizard/TipoCambioCotizacionCard", () => ({
  TipoCambioCotizacionCard: ({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) => (
    <input
      aria-label="TC"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    />
  ),
}));

describe("CapturarTcEmbarque", () => {
  beforeEach(() => mocks.tcEmbarque.mockReset());

  it("cierra el diálogo al presionar Escape cuando no está guardando", () => {
    const cerrar = vi.fn();
    const continuar = vi.fn(async () => undefined);
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CapturarTcEmbarque id="cot-1" cerrar={cerrar} continuar={continuar} />
      </QueryClientProvider>,
    );

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(cerrar).toHaveBeenCalledTimes(1);
    expect(mocks.tcEmbarque).not.toHaveBeenCalled();
  });
});
