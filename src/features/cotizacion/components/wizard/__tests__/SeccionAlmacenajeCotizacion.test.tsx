import { fireEvent, render, screen } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { beforeEach, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import type { CotizacionFormValues } from "../../../types";
import { fetchPrefillAlmacenaje } from "../../../services/prefillAlmacenaje";
import SeccionAlmacenajeCotizacion from "../SeccionAlmacenajeCotizacion";

const org = vi.hoisted(() => ({ organizationId: "org-a" as string | null }));
const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => org }));

function Formulario({ id }: { id: string | null }) {
  const form = useForm<CotizacionFormValues>({ defaultValues: { almacenajeTarifaId: id } });
  return <FormProvider {...form}><SeccionAlmacenajeCotizacion /></FormProvider>;
}

beforeEach(() => {
  org.organizationId = "org-a";
  mock.resetResults();
});

it("sin tarifa avisa al vendedor y no carga precios", () => {
  render(<Formulario id={null} />, { wrapper: createWrapper() });
  expect(screen.getByRole("alert")).toHaveTextContent("Elige una tarifa de almacenaje");
  expect(mock.tableCalls).toHaveLength(0);
});

it("espera a la organización activa y separa el proveedor en caché al cambiar de empresa", async () => {
  const tarifa = (nombre: string) => mock.setTableResult("costeo_tarifas", {
    data: { flete_base: 80, moneda: "MXN", proveedor: { nombre }, almacenaje_periodicidad: "Diaria" },
    error: null,
  });
  org.organizationId = null;
  const { rerender } = render(<Formulario id="t1" />, { wrapper: createWrapper() });
  expect(mock.tableCalls).toHaveLength(0);
  org.organizationId = "org-a";
  tarifa("Bodega A");
  rerender(<Formulario id="t1" />);
  expect(await screen.findByText("Bodega A")).toBeVisible();
  org.organizationId = "org-b";
  tarifa("Bodega B");
  rerender(<Formulario id="t1" />);
  expect(screen.queryByText("Bodega A")).toBeNull();
  expect(await screen.findByText("Bodega B")).toBeVisible();
  expect(mock.tableCalls.map(c => c.opArgs.slice(1))).toEqual([
    [["organization_id", "org-a"], ["id", "t1"]],
    [["organization_id", "org-b"], ["id", "t1"]],
  ]);
});

it("la precarga desde Pricing conserva el rechazo de tarifas no vigentes", async () => {
  mock.setTableResult("costeo_tarifas", { data: { modo: "Almacenaje", estado: "vencida" }, error: null });
  await expect(fetchPrefillAlmacenaje("org-a", "t1", "s1")).rejects.toThrow(/ya no está vigente/);
});

it("un enlace de almacenaje con oportunidad inaccesible no precarga costos", async () => {
  mock.setTableResult("crm_solicitudes_pricing", {
    data: { id: "s1", organization_id: "org-a", oportunidad_id: "op", oportunidad: null, servicio: "Almacenaje" },
    error: null,
  });
  await expect(fetchPrefillAlmacenaje("org-a", "t1", "s1")).rejects.toMatchObject({
    expected: true, message: expect.stringContaining("etapa abierta"),
  });
  expect(mock.tableCalls.some(c => c.table === "costeo_tarifa_recargos")).toBe(false);
});

it("la precarga desde Pricing conserva cantidades decimales y rechaza más de 3 decimales", async () => {
  mock.setTableResult("costeo_tarifas", {
    data: {
      id: "t1", modo: "Almacenaje", moneda: "MXN", flete_base: 100, minimo: null,
      almacenaje_unidad_cobro: "m³", almacenaje_periodicidad: "Diaria",
      vigente_desde: "2026-01-01", vigente_hasta: "2028-12-31",
      estado: "vigente", estado_aprobacion: "vigente", proveedor: { nombre: "Bodega" },
    },
    error: null,
  });
  mock.setTableResult("costeo_tarifa_recargos", { data: [], error: null });
  mock.setTableResult("crm_solicitudes_pricing", {
    data: {
      id: "s1", servicio: "Almacenaje", incluye_almacenaje: true,
      almacenaje_fecha_ingreso: "2027-01-01", almacenaje_fecha_salida: "2027-01-02",
      almacenaje_cantidad: 2.375, almacenaje_notas: "", commodity: "Carga",
    },
    error: null,
  });
  const ok = await fetchPrefillAlmacenaje("org-a", "t1", "s1");
  expect(ok.cantidad).toBe(2.375);
  expect(ok.costos[0].cantidad).toBe(4.75);

  mock.setTableResult("crm_solicitudes_pricing", {
    data: {
      id: "s1", servicio: "Almacenaje", incluye_almacenaje: true,
      almacenaje_fecha_ingreso: "2027-01-01", almacenaje_fecha_salida: "2027-01-02",
      almacenaje_cantidad: 1.2345, almacenaje_notas: "", commodity: "Carga",
    },
    error: null,
  });
  await expect(fetchPrefillAlmacenaje("org-a", "t1", "s1")).rejects.toThrow(/3 decimales/);
});

it("OPS-H3: permite cantidades fraccionarias con hasta 3 decimales y rechaza inválidas", async () => {
  function FormConSubmit() {
    const form = useForm<CotizacionFormValues>({
      defaultValues: { almacenajeTarifaId: "t1", almacenajeFechaIngreso: "2027-01-01", almacenajeFechaSalida: "2027-01-02", almacenajeCantidad: 1 },
    });
    return (
      <FormProvider {...form}>
        <form onSubmit={form.handleSubmit(() => undefined)}>
          <SeccionAlmacenajeCotizacion />
          <button type="submit">Validar</button>
        </form>
      </FormProvider>
    );
  }
  render(<FormConSubmit />, { wrapper: createWrapper() });
  const input = screen.getByLabelText("Cantidad para almacenaje");
  expect(input).toHaveAttribute("min", "0.001");
  expect(input).toHaveAttribute("step", "any");

  fireEvent.change(input, { target: { value: "2.375" } });
  fireEvent.click(screen.getByRole("button", { name: "Validar" }));
  expect(screen.queryByText(/hasta 3 decimales/)).toBeNull();

  fireEvent.change(input, { target: { value: "1.2345" } });
  fireEvent.click(screen.getByRole("button", { name: "Validar" }));
  expect(await screen.findByText(/hasta 3 decimales/)).toBeVisible();

  const ingreso = screen.getByRole("textbox", { name: "Fecha de ingreso al almacén" });
  expect(ingreso).toHaveAttribute("id", "almacenaje-fecha-ingreso");
  expect(screen.getByRole("textbox", { name: "Fecha estimada de salida del almacén" })).toHaveAttribute("id", "almacenaje-fecha-salida");
  fireEvent.change(ingreso, { target: { value: "99/99/9999" } });
  fireEvent.blur(ingreso);
  expect(await screen.findByText(/Fecha inválida\. Usa DD\/MM\/AAAA\./)).toBeVisible();
  fireEvent.change(ingreso, { target: { value: "01/01/2027" } });
  fireEvent.blur(ingreso);
  expect(screen.queryByText(/Fecha inválida\. Usa DD\/MM\/AAAA\./)).toBeNull();
});
