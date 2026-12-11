/**
 * v13.823.164–166 (smoke 162, P1) — Guardado rápido de costos ("Editar costos"
 * → "Guardar Costos"):
 *   - 164: se enviaba SIN sello de concurrencia y siempre fallaba cerrado.
 *   - 165: el segundo guardado recuperaba el sello viejo (la prop) y el
 *     reemplazo borraba `unidad_medida` / `costeo_tarifa_*` de cada fila.
 *
 * La lectura expone una fotografía ESTABLE (filas + sello) para que la prueba
 * cambie ambos datos juntos, igual que la consulta productiva.
 *
 * NO ejecutado en Lovable; corre en GitHub Actions con el resto de la suite.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";

const mutateAsync = vi.hoisted(() => vi.fn());
const notifyError = vi.hoisted(() => vi.fn());
const notifySuccess = vi.hoisted(() => vi.fn());

const costo = (importe: number, notas: string) => ({
  id: "c1", cotizacion_id: "cot-1", concepto: "Flete", moneda: "MXN" as const,
  proveedor: "ACME", cantidad: 1, costo_unitario: importe, costo_total: importe,
  precio_venta: 700, unidad_medida: "contenedor", notas,
  costeo_tarifa_id: "tar-1", costeo_tarifa_recargo_id: "rec-1",
  created_at: "", updated_at: "",
});

const COSTOS_500 = vi.hoisted(() => [
  {
    id: "c1", cotizacion_id: "cot-1", concepto: "Flete", moneda: "MXN",
    proveedor: "ACME", cantidad: 1, costo_unitario: 500, costo_total: 500,
    precio_venta: 700, unidad_medida: "contenedor", notas: "nota previa",
    costeo_tarifa_id: "tar-1", costeo_tarifa_recargo_id: "rec-1",
    created_at: "", updated_at: "",
  },
]);

const COSTOS_600 = [costo(600, "guardado 1")];
const COSTOS_700 = [costo(700, "guardado 2")];
const COSTOS_800 = [costo(800, "guardado 3")];
let snapshot = { costos: COSTOS_500, updatedAt: "2026-09-06T10:00:00Z" };
let falloLectura = false;
const refetch = vi.hoisted(() => vi.fn());

vi.mock("@/features/cotizacion/hooks", () => ({
  useCotizacionCostosSnapshot: () => ({ data: falloLectura ? undefined : snapshot, isLoading: false, isError: falloLectura, refetch }),
  useUpsertCotizacionCostos: () => ({ mutateAsync, isPending: false }),
  useUpdateCotizacion: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

// v13.823.348 — la edición de costos se gatea con la capacidad específica.
vi.mock("@/hooks/shared", () => ({ usePermissions: () => ({ canEdit: true, canWriteCotizaciones: true }) }));
vi.mock("@/features/catalogos/hooks", () => ({ useTasaIVA: () => 0.16 }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError, notifySuccess }));

import SeccionCostosInternosPLDetalle from "../SeccionCostosInternosPLDetalle";

const S0 = "2026-09-06T10:00:00Z";
const S1 = "2026-09-06T11:00:00Z";
const S2 = "2026-09-06T12:00:00Z";

function renderSeccion() {
  return render(
    <SeccionCostosInternosPLDetalle
      cotizacionId="cot-1"
      conceptosUSD={[]}
      conceptosMXN={[]}
      cotizacionUpdatedAt={S0}
      estadoCotizacion="Borrador"
    />,
  );
}

function vista(selloDetalle: string = S0) {
  return (
    <SeccionCostosInternosPLDetalle
      cotizacionId="cot-1"
      conceptosUSD={[]}
      conceptosMXN={[]}
      cotizacionUpdatedAt={selloDetalle}
      estadoCotizacion="Borrador"
    />
  );
}

const abrirEdicion = () =>
  fireEvent.click(screen.getByRole("button", { name: /editar costos/i }));
const guardar = () =>
  fireEvent.click(screen.getByRole("button", { name: /guardar costos/i }));
const escritorio = () => within(screen.getByRole("table", { name: "Costos de escritorio en MXN" }));

function abrirEdicionYGuardar() {
  abrirEdicion();
  guardar();
}

beforeEach(() => {
  mutateAsync.mockReset();
  notifyError.mockReset();
  notifySuccess.mockReset();
  falloLectura = false;
  refetch.mockReset();
  snapshot = { costos: COSTOS_500, updatedAt: S0 };
});

describe("guardado rápido de costos con sello optimista", () => {
  it("ofrece recuperar una lectura fallida sin sugerir recapturar los costos", () => {
    falloLectura = true;
    const view = render(vista());
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron consultar los costos");
    expect(screen.queryByRole("button", { name: "Editar costos" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();

    falloLectura = false;
    view.rerender(vista());
    expect(screen.getByRole("button", { name: "Editar costos" })).toBeEnabled();
  });

  it("envía el sello de la cotización abierta", async () => {
    mutateAsync.mockResolvedValue({ updatedAt: S1, snapshot: { costos: COSTOS_600, updatedAt: S1 } });
    renderSeccion();
    abrirEdicionYGuardar();

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({
      cotizacionId: "cot-1",
      expectedUpdatedAt: S0,
    });
    expect(notifySuccess).toHaveBeenCalledTimes(1);
    expect(notifyError).not.toHaveBeenCalled();
  });

  it("preserva unidad_medida y el vínculo de tarifa al guardar sólo la nota", async () => {
    mutateAsync.mockResolvedValue({ updatedAt: S1, snapshot: { costos: COSTOS_600, updatedAt: S1 } });
    renderSeccion();
    abrirEdicion();
    fireEvent.change(escritorio().getByLabelText(/notas de flete/i), { target: { value: "nota nueva" } });
    guardar();

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0][0].costos[0]).toMatchObject({
      concepto: "Flete",
      moneda: "MXN",
      notas: "nota nueva",
      unidad_medida: "contenedor",
      costeo_tarifa_id: "tar-1",
      costeo_tarifa_recargo_id: "rec-1",
      precio_venta: 700,
    });
  });

  it("tres guardados mantienen filas y sello aunque la prop siga retrasada", async () => {
    mutateAsync
      .mockResolvedValueOnce({ updatedAt: S1, snapshot: { costos: COSTOS_600, updatedAt: S1 } })
      .mockResolvedValueOnce({ updatedAt: S2, snapshot: { costos: COSTOS_700, updatedAt: S2 } })
      .mockResolvedValueOnce({
        updatedAt: "2026-09-06T13:00:00Z",
        snapshot: { costos: COSTOS_800, updatedAt: "2026-09-06T13:00:00Z" },
      });
    const { rerender } = renderSeccion();
    abrirEdicionYGuardar();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));

    // El detalle padre sigue en S0; no puede mezclarse con los costos del hook.
    rerender(vista());
    await waitFor(() => screen.getByRole("button", { name: /editar costos/i }));
    abrirEdicionYGuardar();

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2));
    expect(mutateAsync.mock.calls[1][0].expectedUpdatedAt).toBe(S1);
    expect(mutateAsync.mock.calls[1][0].costos[0].costo_unitario).toBe(600);

    rerender(vista());
    abrirEdicionYGuardar();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(3));
    expect(mutateAsync.mock.calls[2][0].expectedUpdatedAt).toBe(S2);
    expect(mutateAsync.mock.calls[2][0].costos[0]).toMatchObject({
      costo_unitario: 700, notas: "guardado 2",
    });
  });

  it("no mezcla filas y sello cuando detalle y costos responden en distinto orden", async () => {
    mutateAsync.mockResolvedValue({ updatedAt: S2, snapshot: { costos: COSTOS_700, updatedAt: S2 } });
    const { rerender } = renderSeccion();

    // Llega primero el detalle S1, pero la fotografía de costos sigue completa en K0/S0.
    rerender(vista(S1));
    abrirEdicionYGuardar();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ expectedUpdatedAt: S0 });
    expect(mutateAsync.mock.calls[0][0].costos[0].costo_unitario).toBe(500);

    // Después llega la fotografía completa K1/S1 aunque el detalle vuelva retrasado a S0.
    snapshot = { costos: COSTOS_600, updatedAt: S1 };
    rerender(vista(S0));
    abrirEdicionYGuardar();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2));
    expect(mutateAsync.mock.calls[1][0]).toMatchObject({ expectedUpdatedAt: S2 });
    expect(mutateAsync.mock.calls[1][0].costos[0].costo_unitario).toBe(700);
  });

  it("adopta una fotografía externa completa sólo fuera de edición", async () => {
    const { rerender } = renderSeccion();
    abrirEdicion();
    snapshot = { costos: COSTOS_600, updatedAt: S1 };
    rerender(vista());
    expect(escritorio().getByLabelText(/costo unitario de flete/i)).toHaveValue("500");
    fireEvent.click(screen.getByRole("button", { name: /cancelar edición/i }));
    // Fuera de edición hay varios "600" (fila y totales): se comprueba el campo
    // concreto reabriendo la captura.
    await waitFor(() => {
      abrirEdicion();
      expect(escritorio().getByLabelText(/costo unitario de flete/i)).toHaveValue("600");
    });
  });

  it("cancelar restaura el último guardado antes de que llegue el refetch", async () => {
    mutateAsync.mockResolvedValue({ updatedAt: S1, snapshot: { costos: COSTOS_600, updatedAt: S1 } });
    renderSeccion();
    abrirEdicionYGuardar();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    abrirEdicion();
    fireEvent.change(escritorio().getByLabelText(/notas de flete/i), { target: { value: "cancelar esto" } });
    fireEvent.click(screen.getByRole("button", { name: /cancelar edición/i }));
    abrirEdicion();
    expect(escritorio().getByLabelText(/notas de flete/i)).toHaveValue("guardado 1");
  });

  it("un conflicto real deja un solo aviso y conserva la captura modificada", async () => {
    mutateAsync.mockRejectedValue(new Error("LC_CONFLICTO_CONCURRENCIA"));
    const { rerender } = renderSeccion();
    abrirEdicion();
    const costosEscritorio = within(screen.getByRole("table", { name: "Costos de escritorio en MXN" }));
    fireEvent.change(costosEscritorio.getByLabelText(/proveedor de flete/i), {
      target: { value: "PROVEEDOR EDITADO" },
    });
    snapshot = { costos: COSTOS_600, updatedAt: S1 };
    rerender(vista(S1));
    guardar();

    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    expect(notifySuccess).not.toHaveBeenCalled();
    // La captura sigue en pantalla (no se rehidrató desde la BD).
    expect(costosEscritorio.getByLabelText(/proveedor de flete/i)).toHaveValue("PROVEEDOR EDITADO");
  });

  it("edita todos los campos desde tarjetas y guarda por la misma mutación con sello", async () => {
    mutateAsync.mockResolvedValue({ updatedAt: S1, snapshot: { costos: COSTOS_600, updatedAt: S1 } });
    renderSeccion();
    abrirEdicion();
    const movil = within(screen.getByRole("list", { name: "Costos móviles en MXN" }));
    for (const [label, value] of [
      ["Proveedor de Flete", "Transportes Regiomontanos"],
      ["Costo unitario de Flete", "600"], ["Venta total de Flete", "850"],
      ["Notas de Flete", "Entrega en Apodaca"],
    ]) fireEvent.change(movil.getByLabelText(label), { target: { value } });
    // Cambiar de layout no crea una segunda captura ni pierde el estado compartido.
    expect(escritorio().getByLabelText("Costo unitario de Flete")).toHaveValue("600");
    expect(escritorio().getByLabelText("Venta total de Flete")).toHaveValue("850");
    guardar();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ expectedUpdatedAt: S0, costos: [{
      proveedor: "Transportes Regiomontanos", costo_unitario: 600, costo_total: 600,
      precio_venta: 850, notas: "Entrega en Apodaca", unidad_medida: "contenedor",
      costeo_tarifa_id: "tar-1", costeo_tarifa_recargo_id: "rec-1",
    }] });
  });

  it("cancelar cambios móviles restaura también importes y notas de escritorio", () => {
    renderSeccion();
    abrirEdicion();
    const movil = within(screen.getByRole("list", { name: "Costos móviles en MXN" }));
    fireEvent.change(movil.getByLabelText("Costo unitario de Flete"), { target: { value: "999" } });
    fireEvent.change(movil.getByLabelText("Notas de Flete"), { target: { value: "Descartar" } });
    fireEvent.click(screen.getByRole("button", { name: /cancelar edición/i }));
    abrirEdicion();
    expect(movil.getByLabelText("Costo unitario de Flete")).toHaveValue("500");
    expect(escritorio().getByLabelText("Notas de Flete")).toHaveValue("nota previa");
    expect(mutateAsync).not.toHaveBeenCalled();
  });
});

describe("Auditoría97 · venta total fraccionaria con snapshot y CAS", () => {
  const fixture = () => [{ ...COSTOS_500[0], moneda: "USD", cantidad: 960, costo_unitario: 2.65, costo_total: 2544, precio_venta: 3.05 }];
  it("3000 coincide en fila y resumen; cancelar recupera2928 sin persistir", () => {
    snapshot = { costos: fixture(), updatedAt: S0 };
    renderSeccion(); abrirEdicion();
    const tabla = within(screen.getByRole("table", { name: "Costos de escritorio en USD" }));
    fireEvent.change(tabla.getByLabelText("Venta total de Flete"), { target: { value: "3000" } });
    expect(tabla.getByText("3,000.00", { exact: false })).toBeInTheDocument();
    expect(tabla.getAllByText(/456\.00/)).toHaveLength(2);
    expect(screen.queryByText(/3,004\.80/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar edición" }));
    expect(tabla.getAllByText(/2,928\.00/)).toHaveLength(2);
    expect(mutateAsync).not.toHaveBeenCalled();
  });
  it("guarda precio unitario3.125 y la relectura mantiene venta3000/utilidad456", async () => {
    snapshot = { costos: fixture(), updatedAt: S0 };
    mutateAsync.mockImplementation(async ({ costos }: { costos: typeof COSTOS_500 }) => {
      snapshot = { costos, updatedAt: S1 };
      return { updatedAt: S1, snapshot };
    });
    renderSeccion(); abrirEdicion();
    const tabla = within(screen.getByRole("table", { name: "Costos de escritorio en USD" }));
    fireEvent.change(tabla.getByLabelText("Venta total de Flete"), { target: { value: "3000" } });
    guardar();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce());
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ expectedUpdatedAt: S0, costos: [expect.objectContaining({ cantidad: 960, precio_venta: 3.125, costo_total: 2544 })] });
    await waitFor(() => expect(screen.getByRole("button", { name: "Editar costos" })).toBeInTheDocument());
    expect(tabla.getAllByText(/3,000\.00/)).toHaveLength(2);
    expect(tabla.getAllByText(/456\.00/)).toHaveLength(2);
    expect(screen.queryByText(/3,004\.80/)).not.toBeInTheDocument();
  });
});
