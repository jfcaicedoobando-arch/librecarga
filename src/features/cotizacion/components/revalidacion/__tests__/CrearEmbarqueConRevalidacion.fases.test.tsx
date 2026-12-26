import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

// useFiltrosTarifaCotizacion usa TanStack Query: cada render se envuelve en
// un QueryClient aislado (sin reintentos) para no acoplar la prueba al
// QueryClient global de la app.
function renderConQueryClient(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const revalidarTarifa = vi.fn();
const mutateAsync = vi.fn();
const notifyError = vi.fn();
const verificarCostosOAvisar = vi.fn();

vi.mock("@/features/cotizacion/services/revalidacion", () => ({
  revalidarTarifa: (...a: unknown[]) => revalidarTarifa(...a),
}));

vi.mock("@/features/cotizacion/hooks/useRevalidacionTarifa", () => ({
  useCrearEmbarqueBorradorConDecision: () => ({
    mutateAsync: (...a: unknown[]) => mutateAsync(...a),
    isPending: false,
  }),
  useSolicitarReaprobacion: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: (...a: unknown[]) => notifyError(...a),
  notifySuccess: vi.fn(),
  notifyWarning: vi.fn(),
}));

// El candado de costos tiene su propia suite; aquí sólo interesa separar
// revalidación de creación, así que se deja pasar.
vi.mock("@/features/cotizacion/hooks/candadoCostosAviso", () => ({
  verificarCostosOAvisar: (...a: unknown[]) => verificarCostosOAvisar(...a),
}));

vi.mock("react-router", () => ({ useNavigate: () => vi.fn() }));

vi.mock("@/features/costeo/components/BuscarTarifaDialog", () => ({
  BuscarTarifaDialog: ({ open, onElegir }: { open: boolean; onElegir: (row: { id: string }) => void }) =>
    open ? <button onClick={() => onElegir({ id: "tar-1" })}>Seleccionar tar-1</button> : null,
}));

import { CrearEmbarqueConRevalidacion } from "@/features/cotizacion/components/revalidacion/CrearEmbarqueConRevalidacion";

const guardarTc = vi.hoisted(() => vi.fn());
vi.mock("@/features/cotizacion/services/tcEmbarque", () => ({ tcEmbarque: guardarTc }));
vi.mock("@/features/catalogos/hooks", () => ({ useTcDofPorFecha: () => ({ data: { usdMxn: 18.5, fecha: "2026-12-14" } }) }));

const SIN_CAMBIOS = {
  tarifa_vigente: true,
  agente_sin_cupo: false,
  severidad: "sin_cambios" as const,
  cambios: [],
  umbral_pct: 5,
  max_delta_pct: 0,
  tarifa_id_vigente: "tar-1",
};

describe("CrearEmbarqueConRevalidacion · fases separadas", () => {
  beforeEach(() => {
    revalidarTarifa.mockReset();
    mutateAsync.mockReset();
    notifyError.mockReset();
    verificarCostosOAvisar.mockReset();
    verificarCostosOAvisar.mockResolvedValue(true);
  });

  it("permite reintentar la captura de paridad y revalida antes de crear", async () => {
    revalidarTarifa.mockRejectedValueOnce(new Error("LC_COT_TC_REQUERIDO")).mockResolvedValue(SIN_CAMBIOS);
    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} tarifaOriginalId="tar-1" />);
    fireEvent.click(screen.getByRole("button", { name: /crear embarque/i }));
    const guardar = await screen.findByRole("button", { name: /Guardar y revalidar/i });
    expect(guardar).toBeDisabled();
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Traer TC DOF/i }));
    guardarTc.mockRejectedValueOnce(new Error("Conexión interrumpida"));
    fireEvent.click(guardar);
    expect(await screen.findByText("Conexión interrumpida")).toBeVisible();
    expect(guardar).toBeEnabled();
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(revalidarTarifa).toHaveBeenCalledTimes(1);
    fireEvent.click(guardar);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(guardarTc).toHaveBeenCalledWith("cot-1", 18.5);
    expect(revalidarTarifa).toHaveBeenCalledTimes(2);
  });

  it("abre captura ante TC requerido por la RPC final y repite la revalidación", async () => {
    revalidarTarifa.mockResolvedValue(SIN_CAMBIOS);
    mutateAsync.mockRejectedValueOnce(Object.assign(new Error("LC_COT_TC_REQUERIDO: falta TC"), { code: "P0001" }))
      .mockResolvedValueOnce("emb-1");
    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} />);
    fireEvent.click(screen.getByRole("button", { name: /crear embarque/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Traer TC DOF/i }));
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Guardar y revalidar/i }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2));
    expect(revalidarTarifa).toHaveBeenCalledTimes(2);
    expect(notifyError).not.toHaveBeenCalled();
  });

  it("impide refrescar sin tarifa vigente o sustituir por la misma tarifa vencida", async () => {
    revalidarTarifa.mockResolvedValue({ ...SIN_CAMBIOS, severidad: "informativa",
      reaprobacion_vigente: true, tarifa_vigente: false, tarifa_id_vigente: null });
    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} tarifaOriginalId="tar-1" />);
    fireEvent.click(screen.getByRole("button", { name: /crear embarque/i }));
    expect(await screen.findByRole("button", { name: /con tarifa vigente/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /elegir otra tarifa/i }));
    fireEvent.click(await screen.findByText("Seleccionar tar-1"));
    expect(await screen.findByRole("button", { name: /con re-aprobación/i })).toBeEnabled();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("envía una sola sustitución cuando la tarifa elegida es distinta", async () => {
    revalidarTarifa.mockResolvedValue({ ...SIN_CAMBIOS, severidad: "informativa", tarifa_id_vigente: "tar-2" });
    mutateAsync.mockResolvedValue("emb-1");
    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} tarifaOriginalId="tar-2" />);
    fireEvent.click(screen.getByRole("button", { name: /crear embarque/i }));
    fireEvent.click(await screen.findByRole("button", { name: /elegir otra tarifa/i }));
    fireEvent.click(await screen.findByText("Seleccionar tar-1"));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ decision: "sustituida", tarifaIdAplicada: "tar-1" }));
  });

  it("si la revalidación funciona y falla la creación, NO muestra el aviso de revalidación", async () => {
    revalidarTarifa.mockResolvedValue(SIN_CAMBIOS);
    mutateAsync.mockRejectedValue(new Error("no se pudo crear el embarque"));

    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} />);
    fireEvent.click(screen.getByRole("button", { name: /crear embarque/i }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    // La mutation ya notifica su error: aquí no debe haber toast duplicado
    // ni el mensaje equivocado de "No se pudo revalidar la tarifa".
    expect(notifyError).not.toHaveBeenCalled();
  });

  it("si falla la revalidación sí muestra su aviso y no intenta crear", async () => {
    revalidarTarifa.mockRejectedValue(new Error("timeout"));

    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} />);
    fireEvent.click(screen.getByRole("button", { name: /crear embarque/i }));

    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    expect(notifyError.mock.calls[0][1].title).toMatch(/No se pudo revalidar la tarifa/i);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("si el candado de costos no aprueba (fail-closed), no revalida ni crea", async () => {
    verificarCostosOAvisar.mockResolvedValue(false);
    revalidarTarifa.mockResolvedValue(SIN_CAMBIOS);

    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} />);
    fireEvent.click(screen.getByRole("button", { name: /crear embarque/i }));

    await waitFor(() => expect(verificarCostosOAvisar).toHaveBeenCalledWith("cot-1"));
    expect(revalidarTarifa).not.toHaveBeenCalled();
    expect(mutateAsync).not.toHaveBeenCalled();
    // El aviso lo emite el propio candado: aquí no debe haber toast de error.
    expect(notifyError).not.toHaveBeenCalled();
  });

  it("CrearEmbarqueConRevalidacion expone tabIndex=0 en el wrapper mientras revalida", async () => {
    let resolver!: (v: typeof SIN_CAMBIOS) => void;
    revalidarTarifa.mockImplementationOnce(() => new Promise<typeof SIN_CAMBIOS>((res) => { resolver = res; }));
    mutateAsync.mockResolvedValue("emb-1");
    renderConQueryClient(<CrearEmbarqueConRevalidacion cotizacionId="cot-1" numContenedores={1} />);
    const btn = screen.getByRole("button", { name: /crear embarque/i });
    expect(btn.parentElement).not.toHaveAttribute("tabindex");
    fireEvent.click(btn);
    await waitFor(() => expect(btn.parentElement).toHaveAttribute("tabindex", "0"));
    resolver(SIN_CAMBIOS);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
  });
});
