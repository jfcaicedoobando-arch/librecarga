import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/query";
import { cotizaciones } from "../../../queryKeys";
import { EtiquetaHandoverPendiente } from "@/features/crm/components/objetos/EtiquetaHandoverPendiente";
import { HandoverProgramadoCard } from "../HandoverProgramadoCard";

const { inicio, programar, pasar, pendientes } = vi.hoisted(() => ({
  inicio: vi.fn(), programar: vi.fn(), pasar: vi.fn(), pendientes: vi.fn(),
}));
vi.mock("../../../services/handoverProgramado", () => ({
  fetchEstadoHandover: inicio, programarHandover: programar, pasarAHandover: pasar,
  fetchHandoversPendientes: pendientes,
}));
vi.mock("@/lib/date/mx", async (original) => ({
  ...await original<typeof import("@/lib/date/mx")>(), hoyMx: () => "2026-12-10",
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

const aceptada = { id: "cot", estado: "Aceptada", tarifa_id: "tar" };
function montar(cotizacion: typeof aceptada & { fecha_estimada_operacion?: string; handover_liberado_at?: string }, puedeEditar = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const invalidar = vi.spyOn(qc, "invalidateQueries");
  const vista = render(<QueryClientProvider client={qc}>
    <HandoverProgramadoCard cotizacion={cotizacion} puedeEditar={puedeEditar} />
  </QueryClientProvider>);
  const actualizar = (id: string, estimada: string) => vista.rerender(<QueryClientProvider client={qc}>
    <HandoverProgramadoCard cotizacion={{ ...cotizacion, id, fecha_estimada_operacion: estimada }} puedeEditar={puedeEditar} />
  </QueryClientProvider>);
  return { qc, invalidar, actualizar };
}
beforeEach(() => {
  vi.clearAllMocks();
  inicio.mockResolvedValue({ inicio: "2026-12-12", pendiente: true });
  pendientes.mockResolvedValue(new Map([["op", { fechaEstimada: "2026-12-15" }]]));
  programar.mockResolvedValue(undefined);
  pasar.mockResolvedValue(undefined);
});

it("con tarifa futura valida la fecha y refresca cotizaciones y pendientes al guardar", async () => {
  const { qc, invalidar } = montar(aceptada);
  const campo = await screen.findByLabelText("Fecha estimada de operación");
  expect(qc.getQueryData(cotizaciones.estadoHandover("cot", "tar"))).toEqual({ inicio: "2026-12-12", pendiente: true });
  const guardar = screen.getByRole("button", { name: "Guardar fecha" });
  fireEvent.change(campo, { target: { value: "99/99/9999" } });
  fireEvent.blur(campo);
  expect(guardar).toBeDisabled();
  fireEvent.change(campo, { target: { value: "11/12/2026" } });
  expect(guardar).toBeDisabled();
  fireEvent.change(campo, { target: { value: "12/12/2026" } });
  expect(screen.getByRole("button", { name: /Disponible a partir del/ })).toBeDisabled();
  fireEvent.click(guardar);
  await waitFor(() => expect(programar).toHaveBeenCalledWith("cot", "2026-12-12", null));
  expect(invalidar).toHaveBeenCalledWith({ queryKey: cotizaciones.all });
  expect(invalidar).toHaveBeenCalledWith({ queryKey: cotizaciones.handoverPendiente });
  expect(pasar).not.toHaveBeenCalled();
});

it("permite la liberación manual desde el inicio de la tarifa con fecha guardada", async () => {
  inicio.mockResolvedValue({ inicio: "2026-12-10", pendiente: true });
  const { invalidar } = montar({ ...aceptada, fecha_estimada_operacion: "2026-12-15" });
  await screen.findByText(/Tarifa válida a partir/);
  fireEvent.click(screen.getByRole("button", { name: "Pasar a handover" }));
  await waitFor(() => expect(pasar).toHaveBeenCalledWith("cot"));
  expect(invalidar).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.byCotizacion("cot") });
  expect(invalidar).toHaveBeenCalledWith({ queryKey: cotizaciones.all });
  expect(invalidar).toHaveBeenCalledWith({ queryKey: cotizaciones.handoverPendiente });
});

it("sin edición conserva la fecha futura sin ofrecer acciones", async () => {
  montar(aceptada, false);
  expect(await screen.findByText("Pendiente de handover")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

it("no consulta ni muestra programación para una cotización sin aceptar", () => {
  montar({ ...aceptada, estado: "Enviada" });
  expect(inicio).not.toHaveBeenCalled();
  expect(screen.queryByText("Pendiente de handover")).toBeNull();
});

it("comparte la clave de pendientes con CRM y muestra la fecha estimada sólo en la oportunidad correcta", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={qc}>
    <EtiquetaHandoverPendiente oportunidadId="op" />
    <EtiquetaHandoverPendiente oportunidadId="otra" />
  </QueryClientProvider>);
  expect(await screen.findByTestId("bandera-handover")).toHaveTextContent("Pendiente de handover · 15/12/2026");
  expect(pendientes).toHaveBeenCalledOnce();
  expect(qc.getQueryData(cotizaciones.handoverPendiente)).toEqual(new Map([["op", { fechaEstimada: "2026-12-15" }]]));
});

it("RC116-003 · ya vigente y aún sin fecha permite reanudar el traspaso", async () => {
  inicio.mockResolvedValue({ inicio: "2026-12-10", pendiente: true });
  montar(aceptada);
  expect(await screen.findByLabelText("Fecha estimada de operación")).toBeEnabled();
  expect(screen.getByRole("button", { name: "Pasar a handover" })).toBeDisabled();
});

it("RC116-007 · bloquea mientras consulta o falla y permite volver a consultar", async () => {
  inicio.mockRejectedValueOnce(new Error("No hay conexión"));
  montar({ ...aceptada, fecha_estimada_operacion: "2026-12-15" });
  expect(screen.getByRole("status")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Pasar a handover" })).toBeNull();
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo verificar");
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(await screen.findByLabelText("Fecha estimada de operación")).toHaveValue("15/12/2026");
  expect(pasar).not.toHaveBeenCalled();
});

it("RC116-008 · separa capturas por documento y actualiza una fecha limpia", async () => {
  const { actualizar } = montar(aceptada);
  const input = () => screen.findByLabelText("Fecha estimada de operación");
  fireEvent.change(await input(), { target: { value: "14/12/2026" } });
  actualizar("otra", "2026-12-15");
  expect(await input()).toHaveValue("15/12/2026");
  actualizar("otra", "2026-12-16");
  expect(await input()).toHaveValue("16/12/2026");
  fireEvent.change(await input(), { target: { value: "18/12/2026" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar fecha" }));
  await waitFor(() => expect(programar).toHaveBeenCalledWith("otra", "2026-12-18", "2026-12-16"));
});

it("RC116-008 · una actualización concurrente exige reconciliar la captura antes de guardar", async () => {
  const { actualizar } = montar({ ...aceptada, fecha_estimada_operacion: "2026-12-15" });
  const campo = await screen.findByLabelText("Fecha estimada de operación");
  fireEvent.change(campo, { target: { value: "19/12/2026" } });
  actualizar("cot", "2026-12-16");
  expect(campo).toHaveValue("19/12/2026");
  expect(screen.getByRole("alert")).toHaveTextContent("La fecha guardada cambió");
  expect(screen.getByRole("button", { name: "Guardar fecha" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Usar fecha guardada" }));
  expect(campo).toHaveValue("16/12/2026");
  expect(programar).not.toHaveBeenCalled();
});
