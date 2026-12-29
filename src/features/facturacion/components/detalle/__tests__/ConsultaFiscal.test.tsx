import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogConsultarFacturapiResult } from "../DialogConsultarFacturapiResult";
import { NotaCreditoCamposFiscales } from "../NotaCreditoCamposFiscales";
import type { ConsultarFacturapiResult } from "../../../services/facturapi";

const limpiar = vi.hoisted(() => vi.fn());
vi.mock("../../../hooks/useLimpiarPendingVerificado", () => ({
  useLimpiarPendingVerificado: () => ({ mutate: limpiar, isPending: false }),
}));

const datos: ConsultarFacturapiResult = {
  ok: true, reconciliada: false, divergencias: ["Fecha de emisión por verificar"],
  remoto: { status: "valid", cancellation_status: "", canceled_at: null, uuid: "UUID", folio: 1047, serie: "F",
    related_documents: [{ relationship: "04", uuid: "relacionado", folio: 26, serie: "P" }] },
  local: { estado: "Emitida", cancellation_status: "pending", uuid_fiscal: "UUID" },
  xml: { disponible: true, uuid: "UUID", rfc_emisor: "Emisor", rfc_receptor: "Receptor", total: 116, moneda: "USD",
    fecha: "2026-08-24T14:31:11", serie: "F", folio: "1047", estatus_sat: "Vigente", sat_detalle: "Verificada", diferencias: [], error: null },
  reps: [{ pago_id: "pago", folio: "P26", fecha_pago: "2026-08-26", estado_rep: "Timbrado", rep_cancellation_status: "none",
    remoto_status: "valid", remoto_cancellation_status: "", uuid: "UUID-REP", monto: 116, moneda: "USD",
    estatus_sat: "No verificable", diferencias: [], reconciliado: false, error: null }],
};

it("distingue emisión XML, REP y respuesta del SAT sin limpiar el estado de la factura al abrir", () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <DialogConsultarFacturapiResult facturaId="factura" data={datos} />
  </QueryClientProvider></MemoryRouter>);
  expect(screen.getByText("Emisión en XML").parentElement).toHaveTextContent("2026-08-24T14:31:11");
  expect(screen.getByText("SAT: Vigente")).toBeVisible();
  expect(screen.getByText("SAT: No verificable")).toBeVisible();
  expect(screen.getByText("relacionado")).toBeVisible();
  expect(screen.getByText("Fecha de emisión por verificar")).toBeVisible();
  expect(screen.getByRole("button", { name: "Limpiar estado local" })).toBeEnabled();
  expect(limpiar).not.toHaveBeenCalled();
});

it("mantiene la referencia completa de la factura al preparar una nota de crédito", () => {
  const uuid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  render(<NotaCreditoCamposFiscales fecha="2026-08-27" setFecha={vi.fn()} motivo="Descuento" setMotivo={vi.fn()}
    formaPago="03" setFormaPago={vi.fn()} explicacionFormaPago="Operación de prueba" descripcion=""
    setDescripcion={vi.fn()} facturaNumero="F1047" uuidFacturaOriginal={uuid} />);
  expect(screen.getByText("F1047").parentElement).toHaveTextContent(uuid);
  expect(screen.getByText("G02")).toBeVisible();
  expect(screen.getByText("PUE")).toBeVisible();
});
