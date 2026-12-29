import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { FacturaReceptorCard } from "../FacturaReceptorCard";

const consulta = vi.hoisted(() => vi.fn());
vi.mock("@/features/facturacion/services", () => ({ fetchClienteFiscal: consulta }));

function montar() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <FacturaReceptorCard clienteId="cliente" clienteNombre="EMBARQUES" rfcFactura={null} />
  </QueryClientProvider></MemoryRouter>);
}

it("presenta el receptor con el acceso a los faltantes", async () => {
  consulta.mockResolvedValueOnce(null);
  montar();
  expect(screen.getByRole("heading", { name: "Receptor" })).toBeVisible();
  expect(await screen.findByText("Falta CP")).toBeVisible();
  expect(screen.getByRole("link", { name: "Completar datos" })).toHaveAttribute("href", "/clientes/cliente");
  expect(screen.getByText("Falta RFC")).toBeVisible();
});

it("separa el encabezado de la ficha fiscal de sólo lectura", async () => {
  consulta.mockResolvedValueOnce({ codigo_postal: "60000", rfc: "AAA010101AAA", regimen_fiscal: "601", uso_cfdi_default: "G03" });
  montar();
  expect(await screen.findByText("AAA010101AAA")).toBeVisible();
  expect(screen.getByText("60000")).toBeVisible();
  expect(screen.queryByText("Completar datos")).toBeNull();
  expect(screen.getByRole("link", { name: /Embarques/i })).toHaveAttribute("href", "/clientes/cliente");
});
