import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FacturaPagosTabla } from "../FacturaPagosTabla";
import { AccionesPagoFactura } from "../AccionesPagoFactura";
import { AntecedenteCobro } from "@/features/facturacion";
import { SinCobrosVigentes } from "../../refacturacion/TrazabilidadCobro";
import { RefacturacionTrazabilidadSection } from "../../refacturacion/RefacturacionTrazabilidadSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MemoryRouter } from "react-router";
import { Suspense } from "react";

const h = vi.hoisted(() => ({ mobile: false, error: false }));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: () => h.mobile }));
vi.mock("../PagoRepCell", () => ({ PagoRepCell: () => null }));
vi.mock("@/features/tesoreria", () => ({ CobroEnTesoreria: ({ folio, pago }: { folio: string; pago: string }) =>
  <button>{folio} · {pago}</button> }));
vi.mock("../../refacturacion/RefacturacionTrazabilidadCard", () => ({ RefacturacionTrazabilidadCard: () => <p>Expediente</p> }));
vi.mock("../../../hooks/useRefacturacionExpediente", () => ({
  useUltimoCasoRefacturacion: () => ({ data: "caso" }),
  useRefacturacionExpediente: () => ({
    isError: h.error, expediente: {
      caso: { id: "caso", estado: "completado", cliente_origen: "Cliente original" },
      factura_original: { id: "original", numero: "F1026", estado: "Cancelada" },
      factura_nueva: { id: "destino", numero: "F1035", estado: "Pagada" },
      pagos: [
        { id: "previo", factura_id: "original", es_nuevo: false, deleted_at: "2026-08-13" },
        { id: "actual", factura_id: "destino", es_nuevo: true },
      ],
    },
  }),
}));

const pago = {
  id: "actual", organization_id: "org", factura_id: "destino", cuenta_bancaria_id: "cta", fecha_pago: "2026-08-12",
  moneda: "MXN", forma_pago: "03", monto: 120, monto_aplicado_factura: 120, uuid_rep: "rep",
};
it.each([false, true])("muestra el cobro solo en su propia factura y organización, móvil %s", async mobile => {
  h.mobile = mobile;
  const tabla = (org: string) => <MemoryRouter><TooltipProvider>
    <FacturaPagosTabla pagos={[pago]} facturaId="destino" facturaNumero="F1035" organizationId={org}
      moneda="MXN" canEdit onEliminar={vi.fn()} onCancelarRep={vi.fn()} onPreviewRep={vi.fn()} />
  </TooltipProvider></MemoryRouter>;
  const vista = render(tabla("org"));
  expect(await screen.findByText("F1035 · actual")).toBeVisible();
  vista.rerender(tabla("otra"));
  expect(screen.queryByText("F1035 · actual")).toBeNull();
  expect(screen.queryByRole("menuitem")).toBeNull();
});

it("solo abre la confirmación solicitada y no permite eliminar un pago con REP vigente", async () => {
  const onCancelarRep = vi.fn();
  const onEliminar = vi.fn();
  render(<AccionesPagoFactura pago={pago} onCancelarRep={onCancelarRep} onEliminar={onEliminar} />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Más acciones del pago" }), { key: "Enter" });
  expect(await screen.findByRole("menuitem", { name: "Eliminar pago" })).toHaveAttribute("aria-disabled", "true");
  expect(onCancelarRep).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("menuitem", { name: "Cancelar REP ante el SAT" }));
  expect(onCancelarRep).toHaveBeenCalledExactlyOnceWith(pago);
  expect(onEliminar).not.toHaveBeenCalled();
});

it("muestra baja, nueva factura y enlace al expediente solo si coinciden ambos pagos", async () => {
  const caso = (anterior: string) => <>
    <SinCobrosVigentes factura="original" />
    <Suspense fallback={null}><AntecedenteCobro factura="destino" pago="actual" anterior={anterior} /></Suspense>
    <RefacturacionTrazabilidadSection facturaId="original" />
  </>;
  const vista = render(caso("previo"));
  expect(screen.getByText("Sin cobros vigentes. Pago reasignado a F1035.")).toBeVisible();
  expect(screen.getByRole("link", { name: "Ver trazabilidad" })).toHaveAttribute("href", "#trazabilidad-original");
  expect(document.getElementById("trazabilidad-original")).toHaveTextContent("Expediente");
  expect(await screen.findByText("Reasignado desde F1026 · Cliente original · Cancelada")).toBeVisible();
  vista.rerender(caso("ajeno"));
  expect(screen.queryByText(/Reasignado desde/)).toBeNull();
  h.error = true;
  vista.rerender(caso("previo"));
  expect(screen.getByText("Sin cobros vigentes.")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
});
