import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claveEstadosRep } from "../../../hooks/useEstadosRep";
import { PropuestaRepMcp } from "../PropuestaRepMcp";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
const solicitud = "aaa00000-0000-4000-8000-000000000001";
const pago = { id: "cobro", organization_id: "empresa", factura_id: "factura", fecha_pago: "2026-08-14",
  forma_pago: "03", moneda: "MXN", monto: 23141.03, monto_aplicado_factura: 1356.45, estado_rep: "Timbrado",
  serie_rep: "REP-", folio_rep: 21, uuid_rep: "original", rep_cancellation_status: "none" };
const vista = { original: "ORIGINAL", factura: "factura", anterior: 23144.70, recibido: 23141.03, moneda: "MXN",
  aplicado: 1356.45, divisa: "USD", fecha: "2026-08-14", saldo: 0, equivalencia: 0.0586166649, parcialidad: 1, revision: "r1" };

function mostrar(params: string, editable = true, organizacion = "empresa") {
  render(<MemoryRouter initialEntries={["/facturacion/factura?tab=cobros&pago=cobro" + params]}>
    <QueryClientProvider client={new QueryClient()}>
      <PropuestaRepMcp pagos={[pago]} factura="factura" editable={editable} organizacion={organizacion} />
    </QueryClientProvider>
  </MemoryRouter>);
}

describe("Revisión del enlace de sustitución", () => {
  beforeEach(() => invoke.mockReset());
  it("abrir el enlace no inicia acciones y cada autorización conserva el identificador de propuesta", async () => {
    invoke.mockResolvedValueOnce({ data: { ...vista, fase: "preparada" } })
      .mockResolvedValueOnce({ data: { ...vista, fase: "emitido", sustituto: "OTRO" } })
      .mockResolvedValueOnce({ data: { ...vista, fase: "cancelando", sustituto: "OTRO" } });
    mostrar("&mcpRep=" + solicitud + "&confirmar=true&sustitucion=cancelar");
    expect(invoke).not.toHaveBeenCalled();
    expect(screen.getByText("Propuesta del asistente · REP-21")).toBeVisible();
    fireEvent.click(screen.getByText("Revisar sustitución"));
    expect(await screen.findByText("Timbrar sustituto")).toBeDisabled();
    expect(screen.getByRole("dialog", { name: "Sustituir REP-21" })).toBeVisible();
    expect(invoke.mock.calls[0][1].body).toEqual({ pago_id: "cobro", original: "ORIGINAL", sustitucion: "vista", propuestaMcp: solicitud });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Timbrar sustituto"));
    expect(await screen.findByText("Solicitar cancelación del original")).toBeDisabled();
    expect(invoke.mock.calls[1][1].body).toMatchObject({ sustitucion: "timbrar", propuestaMcp: solicitud, revision: "r1" });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Solicitar cancelación del original"));
    expect(await screen.findByText(/LibreCarga revisa el estado cada 30 minutos/)).toBeVisible();
    expect(invoke.mock.calls[2][1].body).toMatchObject({ sustitucion: "cancelar", sustituto: "OTRO", propuestaMcp: solicitud });
    fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([["",true,"empresa"],["&mcpRep=x",true,"empresa"],["&mcpRep="+solicitud,false,"empresa"],
    ["&mcpRep="+solicitud,true,"otra"]] as const)("no ofrece acciones con %s, %s, %s", (params, editar, org) => {
    mostrar(params, editar, org);
    expect(screen.queryByRole("button")).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("el refresco final deja el acuse en pantalla y no vuelve a ofrecer el canje", async () => {
    invoke.mockResolvedValueOnce({ data: { ...vista, fase: "cancelando", sustituto: "OTRO" } })
      .mockResolvedValueOnce({ data: { ...vista, fase: "finalizada", sustituto: "OTRO" } });
    const client = new QueryClient();
    const panel = (uuid_rep: string) => <MemoryRouter initialEntries={["/?pago=cobro&mcpRep=" + solicitud]}>
      <QueryClientProvider client={client}>
        <PropuestaRepMcp pagos={[{ ...pago, uuid_rep }]} factura="factura" editable organizacion="empresa" />
      </QueryClientProvider>
    </MemoryRouter>;
    const { rerender } = render(panel("original"));
    fireEvent.click(screen.getByText("Revisar sustitución"));
    fireEvent.click(await screen.findByText("Actualizar estado"));
    expect(await screen.findByText(/Sustitución completada/)).toBeVisible();
    rerender(panel("OTRO"));
    expect(screen.getByText(/Sustitución completada/)).toBeVisible();
    fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
    expect(screen.queryByText("Revisar sustitución")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("una propuesta vencida no habilita el timbrado", async () => {
    invoke.mockRejectedValueOnce(new Error("Propuesta vencida"));
    mostrar("&mcpRep=" + solicitud);
    expect(screen.getByText("Propuesta del asistente · REP-21")).toBeVisible();
    fireEvent.click(screen.getByText("Revisar sustitución"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("respeta el UUID incluido en la liga y no ofrece sustituir el REP que ya lo reemplazó", () => {
    mostrar("&mcpRep=" + solicitud + "&original=OTRO");
    expect(screen.getByRole("status")).toHaveTextContent("Cambió el REP");
    expect(screen.queryByRole("button")).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("observa el historial sin pedirlo de nuevo y conserva la ventana mientras se actualiza el trámite", async () => {
    const cliente = new QueryClient();
    invoke.mockResolvedValueOnce({ data: { ...vista, fase: "cancelando", sustituto: "OTRO" } });
    render(<MemoryRouter initialEntries={["/?pago=cobro&mcpRep=" + solicitud + "&original=ORIGINAL"]}>
      <QueryClientProvider client={cliente}>
        <PropuestaRepMcp pagos={[pago]} factura="factura" editable organizacion="empresa" />
      </QueryClientProvider>
    </MemoryRouter>);
    fireEvent.click(screen.getByText("Revisar sustitución"));
    expect(await screen.findByText("Actualizar estado")).toBeEnabled();
    cliente.setQueryData(claveEstadosRep("factura", "empresa"), [
      { pago_id: pago.id, fase: "cancelando", folio: "P188", original: "ORIGINAL" },
    ]);
    expect(await screen.findByRole("dialog", { name: /REP-21 → P188/ })).toBeVisible();
    fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
    expect(screen.queryByText("Revisar sustitución")).toBeNull();
    expect(screen.queryByText(/Propuesta del asistente/)).toBeNull();
    expect(invoke).toHaveBeenCalledOnce();
  });
});
