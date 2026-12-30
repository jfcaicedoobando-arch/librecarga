import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FacturaPagosSection } from "../FacturaPagosSection";

const h = vi.hoisted(() => ({ invoke: vi.fn(), descargar: vi.fn(), mutar: vi.fn(), movil: false }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canEmitirFactura: true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: () => h.movil }));
vi.mock("@/features/tesoreria", () => ({ CobroEnTesoreria: () => null }));
vi.mock("@/features/auditoria", () => ({ useRegistrarActividad: () => ({ mutate: h.mutar }) }));
vi.mock("../../../hooks", () => ({
  usePagosFactura: () => ({ data: [pago] }), useEliminarPagoFactura: () => ({ mutateAsync: h.mutar }),
  useTimbrarRep: () => ({ mutateAsync: h.mutar }),
}));
vi.mock("../../../hooks/useSaldoFactura", () => ({
  useNotasCreditoAplicadas: () => ({ data: [] }), useSaldoFacturaServidor: () => ({ data: 0 }),
}));
vi.mock("../../../hooks/useConsultarRep", () => ({ useConsultarRep: () => ({ mutate: h.mutar }) }));
vi.mock("../../../hooks/useCancelarRepController", () => ({ useCancelarRepController: () => ({ confirmar: h.mutar }) }));
vi.mock("../../../services/descargarCfdiFacturapi", () => ({ descargarCfdiFacturapi: h.descargar }));
vi.mock("../../DialogCancelarRep", () => ({ DialogCancelarRep: () => null }));
vi.mock("../../DialogPreviewCfdiPdf", () => ({
  DialogPreviewCfdiPdf: ({ open, uuidRep }: { open: boolean; uuidRep?: string }) => open ? <p>Vista previa {uuidRep}</p> : null,
}));

const ambito = { organization_id: "aa000000-0000-4000-8000-000000000001", factura_id: "bb000000-0000-4000-8000-000000000002" };
const original = "CC000000-0000-4000-8000-000000000003";
const sustituto = "DD000000-0000-4000-8000-000000000004";
const pago = {
  ...ambito, id: "ee000000-0000-4000-8000-000000000005", fecha_pago: "2026-06-05", monto: 200,
  moneda: "MXN", forma_pago: "03", monto_aplicado_factura: 200, estado_rep: "Timbrado", serie_rep: "P",
  folio_rep: 42, uuid_rep: original, rep_cancellation_status: "none",
};
const estado = { original, sustituto, pago_id: pago.id, folio: "P187", fase: "cancelando" };

function montar(datos: Partial<typeof estado> = {}) {
  h.invoke.mockResolvedValueOnce({ data: { ...ambito, estados: [{ ...estado, ...datos }] } });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TooltipProvider>
    <FacturaPagosSection facturaId={pago.factura_id} facturaNumero="F21" organizationId={pago.organization_id}
      moneda="MXN" totalFactura={200} canEdit />
  </TooltipProvider></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  h.movil = false;
});

it.each([false, true])("desde Cobros entrega cada REP sin abrir la revisión fiscal, móvil %s", async movil => {
  h.movil = movil;
  montar();
  const archivos = await screen.findByRole("group", { name: "Archivos del REP sustituto P187" });
  expect(h.descargar).not.toHaveBeenCalled();
  fireEvent.click(within(archivos).getByRole("button", { name: /Descargar XML/ }));
  fireEvent.click(within(archivos).getByRole("button", { name: /Descargar PDF/ }));
  const anterior = within(screen.getByRole("group", { name: "Documentos del REP P42" }));
  fireEvent.click(anterior.getByRole("button", { name: "Descargar XML" }));
  fireEvent.click(anterior.getByRole("button", { name: "Previsualizar PDF del REP" }));
  expect(screen.getByText("Vista previa " + original)).toBeVisible();
  expect(h.descargar.mock.calls).toEqual([
    [{ tipo: "xml", pagoId: pago.id, uuidRep: sustituto }],
    [{ tipo: "pdf", pagoId: pago.id, uuidRep: sustituto }],
    [{ tipo: "xml", pagoId: pago.id, uuidRep: original }],
  ]);
  expect(h.invoke).toHaveBeenCalledExactlyOnceWith("facturapi-cancelar-rep", { body: { ...ambito, sustitucion: "estados" } });
  expect(h.mutar).not.toHaveBeenCalled();
});

it("la revisión conserva ambos documentos sin autorizar ni iniciar la cancelación", async () => {
  montar({ fase: "emitido" });
  h.invoke.mockResolvedValueOnce({ data: {
    ...estado, fase: "emitido", revision: "r1", factura: pago.factura_id, moneda: "MXN", divisa: "MXN",
    anterior: 201, recibido: 200, aplicado: 200, saldo: 0, fecha: pago.fecha_pago, parcialidad: 1, equivalencia: 1,
  } });
  fireEvent.click(await screen.findByRole("button", { name: /Revisar sustitución/ }));
  const dialogo = within(await screen.findByRole("dialog"));
  fireEvent.click(await dialogo.findByRole("button", { name: "Descargar XML del REP original P42" }));
  fireEvent.click(dialogo.getByRole("button", { name: "Descargar XML del REP sustituto P187" }));
  expect(dialogo.getByRole("checkbox")).not.toBeChecked();
  expect(dialogo.getByRole("button", { name: "Solicitar cancelación del original" })).toBeDisabled();
  expect(h.descargar.mock.calls).toEqual([
    [{ tipo: "xml", pagoId: pago.id, uuidRep: original }],
    [{ tipo: "xml", pagoId: pago.id, uuidRep: sustituto }],
  ]);
  expect(h.invoke.mock.calls.map(([, args]) => args.body.sustitucion)).toEqual(["estados", "vista"]);
  expect(h.mutar).not.toHaveBeenCalled();
});

it.each([{ fase: "emitiendo" }, { sustituto: original.toLowerCase() }])("descarta estados ambiguos %o", async datos => {
  montar(datos);
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron consultar las sustituciones");
  expect(screen.queryByRole("button", { name: /Descargar .* del REP sustituto/ })).toBeNull();
  expect(h.descargar).not.toHaveBeenCalled();
});
