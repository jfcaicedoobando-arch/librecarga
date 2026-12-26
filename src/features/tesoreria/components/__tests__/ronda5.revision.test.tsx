import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { Bandeja, Linea } from "../../domain/evidencia";
import { RevertirVinculo } from "../RevertirVinculo";
import { RevisarEvidencia } from "../RevisarEvidencia";

vi.mock("../../hooks/useRevisionMes", () => ({
  useApuntesHistorialBancario: () => ({
    data: [{
      id: "mov-pago-1",
      fecha: "2027-01-20",
      concepto: "Pago proveedor ACME",
      estado_conciliacion: "Conciliado",
      pago_proveedor_id: "pago-prov-1",
    }],
  }),
}));

vi.mock("@/hooks/shared/useAutorEvento", () => ({
  useAutorEvento: () => "Ana Contabilidad",
}));

const lineaCerrada: Linea = {
  id: "lin-1",
  fecha: "2027-01-20",
  concepto: "Remesa ACME",
  referencia: "REF-01",
  importe: -100,
  saldo: null,
  archivo: "estado.csv",
  ocurrencia: 1,
  revision: null,
  vinculos: [{ id: "vinc-1", movimiento: "mov-pago-1", importe: 100, motivo: "Orden original" }],
  historial: [{
    id: "vinc-1",
    movimiento: "mov-pago-1",
    fecha: "2027-01-20",
    importe: 100,
    motivo: "Orden original",
    autor: "u-1",
    creado: "2027-01-21T10:00:00Z",
    reverso: null,
    referencia: "REF-01",
    cobros: [],
  }],
};

const bandejaCerrada: Bandeja = {
  moneda: "USD",
  cierre: "2027-01-31",
  filas: [lineaCerrada],
  movimientos: [{
    id: "mov-pago-1",
    fecha: "2027-01-20",
    concepto: "Pago proveedor ACME",
    referencia: "REF-01",
    importe: -100,
    aplicado: 100,
    version: "1",
  }],
};

describe("Ronda 5 · RevisarEvidencia y RevertirVinculo", () => {
  it("RevisarEvidencia mantiene 'Ver pago' habilitado en periodo cerrado mientras bloquea acciones mutables", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <RevisarEvidencia cuenta="banco" datos={bandejaCerrada} linea={lineaCerrada} ocupado={false} enviar={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Periodo cerrado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver pago" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Revertir vínculo" })).toBeDisabled();
  });

  it("RevertirVinculo permanece abierto y conserva motivo si revertir devuelve false, y cierra si devuelve true", async () => {
    const revertir = vi.fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(
      <RevertirVinculo
        vinculo={{ id: "v-1", movimiento: "m-1", importe: 50, motivo: "Motivo inicial" }}
        moneda="USD"
        referencia="REF-99"
        bloqueado={false}
        revertir={revertir}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Revertir vínculo" }));
    const textarea = screen.getByLabelText("Motivo de la reversión");
    fireEvent.change(textarea, { target: { value: "Duplicado en extracto" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar reversión" }));

    await waitFor(() => expect(revertir).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByLabelText("Motivo de la reversión")).toHaveValue("Duplicado en extracto");

    fireEvent.click(screen.getByRole("button", { name: "Confirmar reversión" }));
    await waitFor(() => expect(revertir).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
