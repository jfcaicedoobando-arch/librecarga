import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CAP_LISTA } from "@/constants/queryCaps";
import { createWrapper } from "@/test/utils/queryWrapper";
import { NuevaTarifaAlmacenajeDialog } from "../NuevaTarifaAlmacenajeDialog";
import { useTarifaAlmacenaje } from "../../hooks/useTarifaAlmacenaje";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
const org = vi.hoisted(() => ({ organizationId: "empresa" as string | null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => org }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock("@/features/costeo", () => ({ TarifaRecargosEditor: () => null }));
vi.mock("@/components/ui/date-picker-mx", () => ({
  DatePickerMx: ({ id, onChange }: { id: string; onChange: (v: string) => void }) =>
    <input id={id} type="date" onChange={(event) => onChange(event.target.value)} />,
}));

beforeEach(() => {
  mock.resetResults();
  org.organizationId = "empresa";
  mock.setTableResult("proveedores", { data: [{ id: "p1", nombre: "Almacén Norte" }], error: null });
});

it("sólo carga almacenes activos de la empresa al abrir y separa las consultas por empresa", async () => {
  const { result, rerender } = renderHook((open: boolean) => useTarifaAlmacenaje(open, vi.fn()),
    { wrapper: createWrapper(), initialProps: false });
  expect(mock.tableCalls).toHaveLength(0);
  rerender(true);
  await waitFor(() => expect(result.current.almacenes.data?.[0].id).toBe("p1"));
  expect(mock.tableCalls[0].opArgs).toEqual([
    ["id, nombre"], ["organization_id", "empresa"], ["tipo", "Almacenes"],
    ["deleted_at", null], ["nombre"], ["id"], [CAP_LISTA],
  ]);
  org.organizationId = "otra";
  mock.setTableResult("proveedores", { data: [], error: null });
  rerender(true);
  await waitFor(() => expect(result.current.almacenes.data).toEqual([]));
  expect(mock.tableCalls[1].opArgs).toContainEqual(["organization_id", "otra"]);
});

it("sin empresa no consulta ni guarda tarifas", async () => {
  org.organizationId = null;
  const guardada = vi.fn();
  const { result } = renderHook(() => useTarifaAlmacenaje(true, guardada), { wrapper: createWrapper() });
  await act(async () => {
    await expect(result.current.guardar.mutateAsync({ tarifa: {
      solicitud_pricing_id: "s", proveedor_id: "p", moneda: "MXN", flete_base: 10, minimo: null,
      unidad: "Tarima", periodicidad: "Diaria", vigente_desde: "2026-10-01", vigente_hasta: "2026-12-31", notas: "",
    }, recargos: [] })).rejects.toThrow("Selecciona una empresa");
  });
  expect(mock.tableCalls).toHaveLength(0);
  expect(mock.rpcCalls).toHaveLength(0);
  expect(guardada).not.toHaveBeenCalled();
});

it("deshabilita el envío incompleto, conserva el vínculo con Pricing y cierra tras guardar", async () => {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  render(<NuevaTarifaAlmacenajeDialog open onOpenChange={onOpenChange} solicitudId="s1" onSaved={onSaved} />,
    { wrapper: createWrapper() });
  const guardar = screen.getByRole("button", { name: "Guardar" });
  expect(guardar).toBeDisabled();
  fireEvent.keyDown(screen.getByLabelText(/Almacén proveedor/), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Almacén Norte" }));
  fireEvent.change(screen.getByLabelText(/Tarifa por unidad/), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText(/Vigente desde/), { target: { value: "2026-10-01" } });
  fireEvent.change(screen.getByLabelText(/Vigente hasta/), { target: { value: "2026-12-31" } });
  expect(guardar).toBeEnabled();
  fireEvent.click(guardar);
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(mock.rpcCalls).toEqual([{
    fn: "crear_tarifa_con_recargos_rpc",
    args: { p_organization_id: "empresa", p_recargos: [], p_tarifa: expect.objectContaining({
      modo: "Almacenaje", proveedor_id: "p1", solicitud_pricing_id: "s1", flete_base: 100,
    }) },
  }]);
});

it("OPS-M11: reinicia el formulario al reabrir o cambiar solicitudId y siempre envía el prop", async () => {
  const { rerender } = render(
    <NuevaTarifaAlmacenajeDialog open onOpenChange={vi.fn()} solicitudId="s1" onSaved={vi.fn()} />,
    { wrapper: createWrapper() },
  );
  fireEvent.change(screen.getByLabelText(/Notas/), { target: { value: "Borrador viejo" } });
  expect(screen.getByLabelText(/Notas/)).toHaveValue("Borrador viejo");

  rerender(<NuevaTarifaAlmacenajeDialog open={false} onOpenChange={vi.fn()} solicitudId="s1" onSaved={vi.fn()} />);
  rerender(<NuevaTarifaAlmacenajeDialog open onOpenChange={vi.fn()} solicitudId="s2" onSaved={vi.fn()} />);
  expect(screen.getByLabelText(/Notas/)).toHaveValue("");

  fireEvent.keyDown(screen.getByLabelText(/Almacén proveedor/), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Almacén Norte" }));
  fireEvent.change(screen.getByLabelText(/Tarifa por unidad/), { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText(/Vigente desde/), { target: { value: "2026-10-01" } });
  fireEvent.change(screen.getByLabelText(/Vigente hasta/), { target: { value: "2026-12-31" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(mock.rpcCalls).toHaveLength(1));
  expect(mock.rpcCalls[0].args).toEqual(expect.objectContaining({
    p_tarifa: expect.objectContaining({ solicitud_pricing_id: "s2" }),
  }));
});

it("envía unidad, periodicidad, moneda y mínimo de cobro seleccionados", async () => {
  render(<NuevaTarifaAlmacenajeDialog open onOpenChange={vi.fn()} solicitudId="s3" onSaved={vi.fn()} />,
    { wrapper: createWrapper() });
  fireEvent.keyDown(screen.getByLabelText(/Almacén proveedor/), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Almacén Norte" }));
  fireEvent.keyDown(screen.getByLabelText(/Unidad de cobro/), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "m³" }));
  fireEvent.keyDown(screen.getByLabelText(/Periodicidad/), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Mensual" }));
  fireEvent.keyDown(screen.getByLabelText(/Moneda/), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "USD" }));
  fireEvent.change(screen.getByLabelText(/Tarifa por unidad/), { target: { value: "80" } });
  fireEvent.change(screen.getByLabelText(/Mínimo de cobro/), { target: { value: "250.5" } });
  fireEvent.change(screen.getByLabelText(/Vigente desde/), { target: { value: "2026-10-01" } });
  fireEvent.change(screen.getByLabelText(/Vigente hasta/), { target: { value: "2026-12-31" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(mock.rpcCalls).toHaveLength(1));
  expect(mock.rpcCalls[0].args).toEqual(expect.objectContaining({
    p_tarifa: expect.objectContaining({
      almacenaje_unidad_cobro: "m³",
      almacenaje_periodicidad: "Mensual",
      unidad_flete: "m³",
      moneda: "USD",
      minimo: 250.5,
    }),
  }));
});
