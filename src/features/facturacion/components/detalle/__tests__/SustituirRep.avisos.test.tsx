import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { revokeAuthOperations } from "@/lib/auth/authOperationScope";
import { resetToastDedupeState } from "@/lib/ui/appFeedback.dedupe";
import { claveEstadosRep } from "../../../hooks/useEstadosRep";
import type { VistaRep } from "../../../services/sustitucionRep";
import { SustituirRep } from "../SustituirRep";

const { invoke, avisos, dismiss } = vi.hoisted(() => ({
  invoke: vi.fn(),
  dismiss: vi.fn(),
  avisos: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("sonner", () => ({ toast: { ...avisos, dismiss } }));
vi.mock("@/lib/observability/reportCaughtError", () => ({ reportCaughtError: vi.fn() }));

const nuevo = "ABCDEF12-3456-4567-89AB-000000000000";
function respuesta(fase: VistaRep["fase"], sustituto: string | null = null) {
  return { data: {
    fase, sustituto, original: "ORIGINAL", factura: "factura", revision: "r1",
    moneda: "MXN", anterior: 23144.70, recibido: 23141.03, divisa: "USD", aplicado: 1356.45,
    saldo: 0, equivalencia: 0.0586166649, parcialidad: 1, fecha: "2026-08-14",
  } satisfies VistaRep };
}
function abrir() {
  const cliente = new QueryClient();
  const invalidar = vi.spyOn(cliente, "invalidateQueries");
  const cerrar = vi.fn();
  const { unmount } = render(<QueryClientProvider client={cliente}>
    <SustituirRep id="cobro" uuid="original" factura="factura" folio="P21" cerrar={cerrar} />
  </QueryClientProvider>);
  return { invalidar, unmount, cerrar };
}
async function autorizar(boton: string) {
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: boton }));
}
const totalAvisos = () => Object.values(avisos).reduce((n, aviso) => n + aviso.mock.calls.length, 0);

describe("Avisos de sustitución del REP", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetToastDedupeState();
    invoke.mockReset();
  });

  it("anuncia cada espera una sola vez en el diálogo y retira el aviso previo del mismo pago", async () => {
    invoke.mockResolvedValueOnce(respuesta("preparada")).mockResolvedValueOnce(respuesta("emitiendo"))
      .mockResolvedValueOnce(respuesta("emitido", nuevo)).mockResolvedValueOnce(respuesta("cancelando", nuevo))
      .mockResolvedValueOnce(respuesta("cancelando", nuevo)).mockResolvedValueOnce(respuesta("finalizada", nuevo));
    const { invalidar } = abrir();
    expect(await screen.findByText("Timbrar sustituto")).toBeDisabled();
    expect(totalAvisos()).toBe(0);
    expect(invalidar).not.toHaveBeenCalled();

    await autorizar("Timbrar sustituto");
    await screen.findByText(/Falta confirmar el timbrado/);
    expect(screen.getByRole("status")).toHaveTextContent(/No vuelvas a timbrar/);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: claveEstadosRep("factura") });
    expect(totalAvisos()).toBe(0);
    const id = dismiss.mock.calls[0][0];
    expect(id).toBeTruthy();
    fireEvent.click(screen.getByText("Actualizar estado"));
    expect(await screen.findByText("Solicitar cancelación del original")).toBeDisabled();
    expect(screen.getByText(/XML verificado\. Falta cancelar el original/)).toHaveAttribute("role", "status");
    expect(dismiss).toHaveBeenNthCalledWith(2, id);
    expect(totalAvisos()).toBe(0);
    await autorizar("Solicitar cancelación del original");
    await screen.findByText(/LibreCarga revisa el estado cada 30 minutos/);
    expect(screen.getByRole("status")).toHaveTextContent(/Puedes cerrar sin repetir/);
    expect(screen.queryByText(/Falta confirmar la cancelación/)).toBeNull();
    expect(dismiss).toHaveBeenNthCalledWith(3, id);
    expect(totalAvisos()).toBe(0);
    fireEvent.click(screen.getByText("Actualizar estado"));
    await waitFor(() => expect(screen.getByText("Actualizar estado")).toBeEnabled());
    expect(totalAvisos()).toBe(0);
    fireEvent.click(screen.getByText("Actualizar estado"));
    expect(await screen.findByText(/Sustitución completada/)).toBeVisible();
    expect(avisos.success).toHaveBeenLastCalledWith(expect.stringMatching(/completada/), expect.objectContaining({
      id, description: expect.stringMatching(/XML nuevo y el acuse/),
    }));
    expect(totalAvisos()).toBe(1);
    for (const [, opciones] of [...avisos.info.mock.calls, ...avisos.success.mock.calls]) {
      expect(opciones.action).toBeUndefined();
      expect(opciones.cancel).toBeUndefined();
    }
    expect(avisos.warning).not.toHaveBeenCalled();
    expect(invoke.mock.calls.map(([, opciones]) => opciones.body.sustitucion))
      .toEqual(["vista", "timbrar", "consultar", "cancelar", "consultar", "consultar"]);
  });

  it.each([
    ["emitiendo", "sin_timbre", null, /Timbrado.*rechazado/],
    ["cancelando", "rechazada", nuevo, /Cancelación rechazada/],
  ] as const)("abrir en %s es silencioso y la consulta avisa de %s", async (inicial, final, uuid, titulo) => {
    invoke.mockResolvedValueOnce(respuesta(inicial, uuid)).mockResolvedValueOnce(respuesta(final, uuid));
    abrir();
    const consultar = await screen.findByText("Actualizar estado");
    expect(totalAvisos()).toBe(0);
    fireEvent.click(consultar);
    await waitFor(() => expect(avisos.warning).toHaveBeenCalledOnce());
    expect(avisos.warning.mock.calls[0][0]).toMatch(titulo);
    expect(totalAvisos()).toBe(1);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("una respuesta perdida conserva el error en pantalla y dirige a consultar, sin reenviar", async () => {
    const error = new Error("Sin respuesta");
    invoke.mockResolvedValueOnce(respuesta("preparada")).mockRejectedValueOnce(error);
    const { invalidar } = abrir();
    await autorizar("Timbrar sustituto");
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin respuesta");
    expect(avisos.error).toHaveBeenCalledWith(expect.stringMatching(/confirmar el timbrado/), expect.objectContaining({
      description: expect.stringMatching(/Actualizar estado.*sin repetir/),
      action: expect.objectContaining({ label: "Ver detalles" }),
    }));
    expect(totalAvisos()).toBe(1);
    expect(screen.getByText("Actualizar estado")).toBeEnabled();
    expect(screen.queryByText("Timbrar sustituto")).toBeNull();
    expect(invalidar).toHaveBeenCalledWith({ queryKey: claveEstadosRep("factura") });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("una respuesta perdida al cancelar se recupera sin dejar el aviso de error sobre el seguimiento", async () => {
    invoke.mockResolvedValueOnce(respuesta("preparada")).mockResolvedValueOnce(respuesta("emitido", nuevo))
      .mockRejectedValueOnce(new Error("Respuesta perdida")).mockResolvedValueOnce(respuesta("cancelando", nuevo));
    abrir();
    await autorizar("Timbrar sustituto");
    expect(await screen.findByText("Solicitar cancelación del original")).toBeDisabled();
    expect(avisos.success).not.toHaveBeenCalled();
    const id = dismiss.mock.calls[0][0];
    expect(id).toBeTruthy();
    await autorizar("Solicitar cancelación del original");
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(avisos.error).toHaveBeenCalledWith(expect.stringMatching(/cancelación/), expect.objectContaining({ id }));
    fireEvent.click(screen.getByText("Actualizar estado"));
    expect(await screen.findByText(/LibreCarga revisa el estado cada 30 minutos/)).toBeVisible();
    expect(dismiss).toHaveBeenNthCalledWith(2, id);
    expect(avisos.info).not.toHaveBeenCalled();
    expect(totalAvisos()).toBe(1);
  });

  it.each([
    ["preparada", "Timbrar sustituto", "emitiendo", /No vuelvas a timbrar/],
    ["emitido", "Solicitar cancelación del original", "cancelando", /cada 30 minutos/],
  ] as const)("si se desmonta antes de recibir %s, conserva el aviso informativo sin diagnóstico", async (fase, boton, final, pista) => {
    let resolver!: () => void;
    const pendiente = new Promise<void>(resolve => { resolver = resolve; });
    const uuid = fase === "emitido" ? nuevo : null;
    invoke.mockResolvedValueOnce(respuesta(fase, uuid))
      .mockImplementationOnce(async () => { await pendiente; return respuesta(final, uuid); });
    const { unmount, invalidar } = abrir();
    await autorizar(boton);
    unmount();
    await act(async () => { resolver(); await pendiente; });
    await waitFor(() => expect(avisos.info).toHaveBeenCalledOnce());
    const opciones = avisos.info.mock.calls[0][1];
    expect(opciones.description).toMatch(pista);
    expect(opciones.action).toBeUndefined();
    expect(dismiss).not.toHaveBeenCalled();
    expect(invalidar).toHaveBeenCalledWith({ queryKey: claveEstadosRep("factura") });
  });

  it("avisa del sustituto timbrado si se cerró el diálogo antes de recibir el resultado", async () => {
    let resolver!: () => void;
    const pendiente = new Promise<void>(resolve => { resolver = resolve; });
    invoke.mockResolvedValueOnce(respuesta("preparada"))
      .mockImplementationOnce(async () => { await pendiente; return respuesta("emitido", nuevo); });
    const { unmount } = abrir();
    await autorizar("Timbrar sustituto");
    unmount();
    await act(async () => { resolver(); await pendiente; });
    expect(avisos.success).toHaveBeenCalledWith(expect.stringMatching(/sustituto timbrado.*ABCDEF12/), expect.objectContaining({
      description: expect.stringMatching(/Falta cancelar el original/),
    }));
    expect(totalAvisos()).toBe(1);
  });

  it("no publica en otra sesión un aviso del pago que se estaba verificando", async () => {
    invoke.mockResolvedValueOnce(respuesta("emitiendo")).mockImplementationOnce(async () => {
      revokeAuthOperations();
      return respuesta("emitido", nuevo);
    });
    const { invalidar, cerrar } = abrir();
    fireEvent.click(await screen.findByText("Actualizar estado"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cambió la sesión");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(cerrar).toHaveBeenCalledOnce();
    expect(invalidar).not.toHaveBeenCalled();
    expect(totalAvisos()).toBe(0);
  });

  it.each([
    ["preparada", "Timbrar sustituto", "emitido"],
    ["emitido", "Solicitar cancelación del original", "cancelando"],
  ] as const)("descarta la vista %s si cambia la sesión durante el envío", async (fase, boton, final) => {
    let responder!: () => void;
    const pendiente = new Promise<void>(resolve => { responder = resolve; });
    invoke.mockResolvedValueOnce(respuesta(fase, fase === "emitido" ? nuevo : null))
      .mockImplementationOnce(async () => { await pendiente; return respuesta(final, nuevo); });
    const { invalidar } = abrir();
    await autorizar(boton);
    expect(invoke).toHaveBeenCalledTimes(2);
    await act(async () => { revokeAuthOperations(); });
    expect(screen.getByRole("alert")).toHaveTextContent("Vuelve a abrir el cobro");
    expect(screen.queryByText(nuevo)).toBeNull();
    await act(async () => { responder(); await pendiente; });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(boton)).toBeNull();
    expect(screen.queryByText("Actualizar estado")).toBeNull();
    expect(invalidar).not.toHaveBeenCalled();
    expect(totalAvisos()).toBe(0);
  });

  it("descarta el permiso marcado aunque se pulse el botón antes de repintar la nueva sesión", async () => {
    invoke.mockResolvedValueOnce(respuesta("preparada"));
    abrir();
    fireEvent.click(await screen.findByRole("checkbox"));
    const boton = screen.getByText("Timbrar sustituto");
    await act(async () => { revokeAuthOperations(); fireEvent.click(boton); });
    expect(invoke).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toHaveTextContent("Cambió la sesión");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it.each([
    ["desconocida", null], ["emitido", null], ["emitido", "original"], ["cancelando", ""],
    ["rechazada", null], ["finalizada", "   "], ["preparada", nuevo],
  ] as const)("no anuncia éxito ni pide autorización si la respuesta es %s con sustituto %s", async (fase, sustituto) => {
    invoke.mockResolvedValueOnce(respuesta("emitiendo"))
      .mockResolvedValueOnce({ data: { ...respuesta("emitiendo").data, fase, sustituto } });
    abrir();
    fireEvent.click(await screen.findByText("Actualizar estado"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(avisos.error).toHaveBeenCalledOnce();
    expect(totalAvisos()).toBe(1);
  });
});
