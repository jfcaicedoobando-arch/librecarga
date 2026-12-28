import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccionesPagoFactura } from "../AccionesPagoFactura";

const { invoke, invalidar } = vi.hoisted(() => ({ invoke: vi.fn(), invalidar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("../../../hooks/invalidarRep", () => ({ invalidarTrasRep: invalidar }));

const pago = { id: "cobro", fecha_pago: "2026-08-14", factura_id: "factura", forma_pago: "03", moneda: "MXN",
  monto: 23141.03, monto_aplicado_factura: 1356.4496, estado_rep: "Timbrado", serie_rep: "P", folio_rep: 21, uuid_rep: "original" };
const vista = { original: "ORIGINAL", factura: "factura", anterior: 23144.70, recibido: 23141.03, moneda: "MXN",
  aplicado: 1356.45, divisa: "USD", fecha: "2026-08-14", saldo: 0, equivalencia: 0.0586166649, parcialidad: 1, revision: "r1" };
function respuesta(fase: string, sustituto: string | null = null) {
  return { data: { ...vista, fase, sustituto }, error: null };
}
async function abrir() {

  render(<QueryClientProvider client={new QueryClient()}>
    <AccionesPagoFactura pago={pago} onCancelarRep={vi.fn()} onEliminar={vi.fn()} />
  </QueryClientProvider>);
  fireEvent.pointerDown(screen.getByRole("button", { name: "Más acciones del pago" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByText("Sustituir REP"));

}

describe("Sustituir REP", () => {
  beforeEach(() => { invoke.mockReset(); invalidar.mockReset(); });

  it("coteja antes de timbrar, vuelve a pedir autorización y sólo refresca después del acuse", async () => {
    invoke.mockResolvedValueOnce(respuesta("preparada")).mockResolvedValueOnce(respuesta("emitido", "NUEVO"))
      .mockResolvedValueOnce(respuesta("cancelando", "NUEVO")).mockResolvedValueOnce(respuesta("finalizada", "NUEVO"));
    await abrir();
    const timbrar = await screen.findByRole("button", { name: "Timbrar sustituto" });
    expect(timbrar).toBeDisabled();
    expect(screen.getByText(/0.0586166649/)).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(timbrar);
    const cancelar = await screen.findByRole("button", { name: "Solicitar cancelación del original" });
    expect(cancelar).toBeDisabled();
    expect(screen.getByText("NUEVO")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(cancelar);
    expect(invalidar).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText("Actualizar estado"));
    expect(await screen.findByText(/Sustitución completada/)).toBeVisible();
    expect(invalidar).toHaveBeenCalledWith(expect.anything(), "factura");
    const base = { pago_id: "cobro", original: "ORIGINAL" };
    expect(invoke.mock.calls.map(([, v]) => v.body)).toEqual([
      { ...base, sustitucion: "vista" },
      { ...base, sustitucion: "timbrar", confirmar: true, revision: "r1", sustituto: null },
      { ...base, sustitucion: "cancelar", confirmar: true, revision: "r1", sustituto: "NUEVO" },
      { ...base, sustitucion: "consultar" },
    ]);
    fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("ante respuesta perdida sólo permite consultar, sin repetir el timbrado", async () => {
    invoke.mockResolvedValueOnce(respuesta("preparada")).mockRejectedValueOnce(new Error("Sin confirmación"))
      .mockResolvedValueOnce(respuesta("emitiendo"));
    await abrir();
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByText("Timbrar sustituto"));
    expect(await screen.findByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByText("Actualizar estado"));
    expect(await screen.findByText(/Falta confirmar el timbrado/)).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("descarta una respuesta ajena al UUID solicitado", async () => {
    invoke.mockResolvedValueOnce({ data: { ...vista, original: "OTRO", fase: "emitido" } });
    await abrir();
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it.each(["rechazada", "coincide", "sin_timbre"])("detiene acciones en %s", async fase => {
    invoke.mockResolvedValueOnce(respuesta(fase));
    await abrir();
    expect(await screen.findByText("ORIGINAL")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
