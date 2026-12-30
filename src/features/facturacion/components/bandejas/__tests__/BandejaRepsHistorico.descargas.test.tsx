import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { BandejaRepsHistorico } from "../BandejaRepsHistorico";

const { consultar, descargar, pagina } = vi.hoisted(() => ({ consultar: vi.fn(), descargar: vi.fn(), pagina: vi.fn() }));
vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ organizationId: "org-a", loading: false }),
}));
vi.mock("../../../services/bandejas", () => ({ fetchRepsHistorico: pagina, REP_HISTORICO_SORT_KEYS: ["timbrado"] }));
vi.mock("../../../hooks/useConsultarRep", () => ({ useConsultarRep: () => ({ mutate: consultar, isPending: false }) }));
vi.mock("../../../services/descargarCfdiFacturapi", () => ({ descargarCfdiFacturapi: descargar }));

it("desde la tabla descarga los dos archivos del UUID mostrado incluso si figura cancelado", async () => {
  const uuidRep = "AA000000-0000-4000-8000-000000000001";
  pagina.mockResolvedValue({ count: 1, rows: [{
    id: "cobro", factura_id: "factura", factura_numero: "F-01", cliente_nombre: "Cliente de prueba",
    folio_rep: "P-21", uuid_rep: uuidRep, fecha_pago: "2026-10-15", timbrado_rep_en: "2026-10-20",
    monto: 100, moneda: "MXN", rep_cancellation_status: "accepted",
  }] });
  render(<QueryClientProvider client={new QueryClient()}><NuqsTestingAdapter hasMemory>
    <MemoryRouter><BandejaRepsHistorico /></MemoryRouter>
  </NuqsTestingAdapter></QueryClientProvider>);
  expect(await screen.findByText(uuidRep)).toBeVisible();
  expect(screen.getByText("Cancelado")).toBeVisible();
  for (const tipo of ["XML", "PDF"]) {
    const boton = screen.getByRole("button", { name: `Descargar ${tipo} del REP P-21` });
    fireEvent.click(boton);
    await waitFor(() => expect(boton).toBeEnabled());
  }
  expect(descargar.mock.calls).toEqual([
    [{ tipo: "xml", pagoId: "cobro", uuidRep }], [{ tipo: "pdf", pagoId: "cobro", uuidRep }],
  ]);
  expect(consultar).not.toHaveBeenCalled();
});
