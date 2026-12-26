import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { FacturaCxP } from "../../../types/proveedorFacturas";
import { CoberturaInvoice } from "../CoberturaInvoice";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));

const factura = {
  id: "costo", proveedor_nombre: "Agente", folio_proveedor: "F-321", total: 40, moneda: "USD",
  tipo_cambio_usd: 18.5, fecha_emision: "2026-10-06", archivo_pdf_url: null,
} as FacturaCxP;

function mostrar() {
  render(<QueryClientProvider client={new QueryClient()}>
    <CoberturaInvoice factura={factura} org="org" />
  </QueryClientProvider>);
}

it("muestra por separado la provisión original, la parte facturada y el saldo", async () => {
  rpc.mockResolvedValueOnce({ data: [{
    source: "0d88fb79-a4fa-4cd3-b532-49dd837c3136", original: 100.19, covered: 40, remaining: 60.19,
    review: false, currency: "USD",
  }] });
  mostrar();
  expect(screen.getByText(/Falta adjuntar el PDF/)).toHaveTextContent("18.5000 MXN por USD");
  expect(await screen.findByText(/Estimado USD 100\.19/)).toHaveTextContent("Saldo estimado USD 60.19");
  expect(screen.getByRole("heading", { level: 3, name: "Costo estimado del embarque" })).toBeVisible();
  expect(rpc).toHaveBeenCalledWith("invoice_control", { p_factura: factura.id });
});

it("distingue un error de acceso de una compra histórica sin vínculo", async () => {
  rpc.mockResolvedValueOnce({ error: { message: "datos privados" } }).mockResolvedValueOnce({ data: [] });
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  expect(await screen.findByText(/Sin concepto vinculado/)).toHaveTextContent("póliza previa en LibrePaq");
});
