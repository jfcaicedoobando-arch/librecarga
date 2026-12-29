import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nombreRep } from "../nombreRep";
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
  afterEach(() => { vi.unstubAllGlobals(); });

  it("Escape cierra la revisión sin confirmar ni ejecutar el timbrado", async () => {
    invoke.mockResolvedValueOnce(respuesta("preparada"));
    await abrir();
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Más acciones del pago" })).toBeVisible();
    expect(invoke).toHaveBeenCalledOnce();
  });

  it("sin folio identifica el documento una sola vez", () => {
    expect(nombreRep("")).toBe("REP");
    expect(nombreRep("P21")).toBe("REP P21");
    expect(nombreRep("REP-21")).toBe("REP-21");
  });

  it.each([
    [1228500.27, 1228500, "MXN -0.27", "El cobro es menor que el REP."],
    [19.99, 20, "MXN 0.01", "El cobro es mayor que el REP."],
    [10.075, 10.08, "MXN 0.00", "Los importes coinciden."],
  ] as const)("coteja en centavos el REP de %s con el cobro de %s", async (anterior, recibido, diferencia, sentido) => {
    invoke.mockResolvedValueOnce({ data: { ...vista, fase: "preparada", anterior, recibido } });
    await abrir();
    expect(await screen.findByText("Cobro − REP original")).toBeVisible();
    expect(screen.getByText(diferencia)).toBeVisible();
    expect(screen.getByText(sentido)).toBeVisible();
    expect(screen.getByText("Paso 1 de 2")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copiar sustituto" })).toBeNull();
    expect(screen.getByRole("button", { name: "Timbrar sustituto" })).toBeDisabled();
  });

  it("copia cada UUID y avisa si falla sin autorizar la cancelación", async () => {
    invoke.mockResolvedValueOnce(respuesta("emitido", "SUSTITUTO"));
    await abrir();
    expect(await screen.findByText("Paso 2 de 2")).toBeVisible();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    fireEvent.click(screen.getByRole("button", { name: "Copiar original" }));
    expect(await screen.findByText("UUID original copiado")).toBeVisible();
    const copiar = screen.getByRole("button", { name: "Copiar sustituto" });
    writeText.mockRejectedValueOnce(new Error("Acceso denegado"));
    fireEvent.click(copiar);
    expect(await screen.findByText(/Selecciona el UUID sustituto/)).toBeVisible();
    fireEvent.click(copiar);
    expect(await screen.findByText("UUID sustituto copiado")).toBeVisible();
    expect(writeText.mock.calls).toEqual([["ORIGINAL"], ["SUSTITUTO"], ["SUSTITUTO"]]);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Solicitar cancelación del original" })).toBeDisabled();
    expect(invoke).toHaveBeenCalledOnce();
  });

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
    invoke.mockResolvedValueOnce({ error: new Error("Acuse no verificable") });
    fireEvent.click(screen.getByRole("button", { name: "Ver historial" }));
    expect(await screen.findByText(/No se pudo verificar el historial/)).toBeVisible();
    expect(invoke.mock.calls[4][1].body).toEqual({ pago_id: "cobro", uuid_actual: "NUEVO", sustitucion: "historial" });
    fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
    expect(await screen.findByText(/Sustitución completada/)).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(5);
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

  it("tras perder la respuesta de cancelación, una lectura anterior no autoriza repetirla", async () => {
    invoke.mockResolvedValueOnce(respuesta("emitido", "NUEVO"))
      .mockRejectedValueOnce(new Error("Sin respuesta"))
      .mockResolvedValueOnce(respuesta("emitido", "NUEVO"))
      .mockResolvedValueOnce(respuesta("cancelando", "NUEVO"));
    await abrir();
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByText("Solicitar cancelación del original"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin respuesta");
    expect(screen.getByText("ORIGINAL")).toBeVisible();
    expect(screen.getByText("NUEVO")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByText("Actualizar estado"));
    expect(await screen.findByText(/No se confirmó el estado de la cancelación/)).toBeVisible();
    expect(screen.queryByText("Solicitar cancelación del original")).toBeNull();
    fireEvent.click(screen.getByText("Actualizar estado"));
    expect(await screen.findByText(/Acuse pendiente/)).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(invoke.mock.calls.map(([, v]) => v.body.sustitucion)).toEqual(["vista", "cancelar", "consultar", "consultar"]);
  });

  it.each(["rechazada", "coincide", "sin_timbre"])("detiene acciones en %s", async fase => {
    invoke.mockResolvedValueOnce(respuesta(fase, fase === "rechazada" ? "NUEVO" : null));
    await abrir();
    expect(await screen.findByText("ORIGINAL")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
