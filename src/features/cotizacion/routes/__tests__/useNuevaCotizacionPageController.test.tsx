/**
 * Pruebas del controlador de página de "Nueva cotización" (paso 6 auditoría).
 * Cubre: lectura de `?oportunidad=` y gating del prefill, onFinalized
 * (savedId + limpieza del borrador), autosave (enabled=true y pausa durante la
 * restauración), cierre/navegaciones del success dialog, estado de la plantilla
 * y propagación del conflicto de pestaña / resincronización del sello.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderHook, act } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createWrapper } from "@/test/utils/queryWrapper";

const navigateSpy = vi.fn();
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => navigateSpy,
}));

vi.mock("@/hooks/shared", () => ({
  useToast: () => ({ toast: vi.fn() }),
  usePermissions: () => ({ canCrearEmbarqueDesdeCotizacion: true }),
  useDocumentTitle: vi.fn(),
}));
vi.mock("@/features/auditoria", () => ({ useRegistrarActividad: () => ({ mutate: vi.fn() }) }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: "org-1" }),
}));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "u@x.mx" } }),
}));
vi.mock("@/features/cliente/hooks", () => ({
  useClientesForSelect: () => ({ data: [{ id: "cli-1", nombre: "ACME" }] }),
}));

const wizardState = {
  form: { getValues: () => ({ prospectoEmpresa: "ACME" }), setValue: vi.fn(), trigger: vi.fn() },
  cotizacionId: null as string | null,
  currentStep: 1,
  costosInternos: [],
  conceptosUSD: [], conceptosMXN: [], tipoCambioUsd: 20.4,
  setConceptosUSD: vi.fn(), setConceptosMXN: vi.fn(), setTipoCambioUsd: vi.fn(),
  selloActual: null,
  setCotizacionId: vi.fn(),
  setCurrentStep: vi.fn(),
  setCostosInternos: vi.fn(),
  resincronizarSello: vi.fn(),
};
const wizardArgs: Record<string, unknown>[] = [];
vi.mock("@/features/cotizacion/hooks", () => ({
  useCreateCotizacion: () => ({ mutateAsync: vi.fn() }),
  useUpdateCotizacion: () => ({ mutateAsync: vi.fn() }),
  useUpsertCotizacionCostos: () => ({ mutateAsync: vi.fn() }),
  useCotizacionWizardForm: (args: Record<string, unknown>) => {
    wizardArgs.push(args);
    return wizardState;
  },
}));

const autosaveArgs: Record<string, unknown>[] = [];
const clearDraft = vi.fn();
const descartarConflicto = vi.fn();
const conflicto = { externo: false };
vi.mock("@/features/cotizacion/hooks/wizard/useCotizacionDraftAutosave", () => ({
  useCotizacionDraftAutosave: (args: Record<string, unknown>) => {
    autosaveArgs.push(args);
    return { flush: vi.fn(), conflictoExterno: conflicto.externo, descartarConflicto };
  },
  clearDraft: (...a: unknown[]) => clearDraft(...a),
}));

const prefillArgs: Record<string, unknown>[] = [];
const pricingPrefillArgs: Record<string, unknown>[] = [];
const pricingPrefillState: ReturnType<typeof import("@/features/cotizacion/hooks/wizard/usePrefillContextoPricing").usePrefillContextoPricing> = { estado: "inactivo", isLoading: false, bloqueoCliente: null, validacion: null };
vi.mock("@/features/cotizacion/hooks/wizard/usePrefillContextoPricing", () => ({ usePrefillContextoPricing: (args: Record<string, unknown>) => { pricingPrefillArgs.push(args); return pricingPrefillState; } }));
const prefillAlmacenajeMock = vi.fn();
vi.mock("@/features/cotizacion/hooks/wizard/usePrefillTarifaAerea", () => ({ usePrefillTarifaAerea: () => undefined }));
vi.mock("@/features/cotizacion/hooks/wizard/usePrefillAlmacenaje", () => ({
  usePrefillAlmacenaje: (args: Record<string, unknown>) => { prefillAlmacenajeMock(args); return undefined; },
}));
vi.mock("@/features/cotizacion/hooks/wizard/usePrefillProspectoOportunidad", () => ({
  usePrefillProspectoOportunidad: (args: Record<string, unknown>) => { prefillArgs.push(args); },
}));

const draftRestore = {
  restaurando: false,
  pendienteBorrador: false,
  draftDetectado: null as { savedAt: string } | null,
  banderaBorrador: false,
  conflictoSello: false,
  permitePrefillProspecto: true,
  resincronizando: false,
  handleResincronizar: vi.fn(),
  handleRestore: vi.fn(),
  handleDiscard: vi.fn(),
};
vi.mock("../useDraftRestore", () => ({
  useDraftRestore: () => draftRestore,
}));

import { useNuevaCotizacionPageController } from "../useNuevaCotizacionPageController";

function wrapper(search = "") {
  const QueryWrapper = createWrapper();
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryWrapper>
        <MemoryRouter initialEntries={[{ pathname: "/cotizaciones/nueva", search }]}>
          {children}
        </MemoryRouter>
      </QueryWrapper>
    );
  };
}

const render = (search = "") =>
  renderHook(() => useNuevaCotizacionPageController(), { wrapper: wrapper(search) });

beforeEach(() => {
  vi.clearAllMocks();
  wizardArgs.length = 0;
  autosaveArgs.length = 0;
  prefillArgs.length = 0;
  pricingPrefillArgs.length = 0;
  pricingPrefillState.estado = "inactivo";
  pricingPrefillState.validacion = null;
  wizardState.cotizacionId = null;
  wizardState.currentStep = 1;
  draftRestore.restaurando = false;
  draftRestore.pendienteBorrador = false;
  draftRestore.permitePrefillProspecto = true;
  draftRestore.conflictoSello = false;
  draftRestore.draftDetectado = null;
  draftRestore.banderaBorrador = false;
  conflicto.externo = false;
});

describe("useNuevaCotizacionPageController — oportunidad y prefill", () => {
  it("sin ?oportunidad no habilita el prefill", () => {
    render();
    expect(prefillArgs.at(-1)).toMatchObject({ oportunidadId: null, enabled: false });
  });

  it("con ?oportunidad y permiso habilita el prefill", () => {
    render("?oportunidad=opp-9");
    expect(prefillArgs.at(-1)).toMatchObject({ oportunidadId: "opp-9", enabled: true });
  });

  it("no precarga si el borrador aún no se decidió", () => {
    draftRestore.permitePrefillProspecto = false;
    render("?oportunidad=opp-9");
    expect(prefillArgs.at(-1)?.enabled).toBe(false);
  });

  it("no precarga si ya existe cotizacionId", () => {
    wizardState.cotizacionId = "cot-1";
    render("?oportunidad=opp-9");
    expect(prefillArgs.at(-1)?.enabled).toBe(false);
  });
});

describe("useNuevaCotizacionPageController — success dialog y plantilla", () => {
  it("onFinalized guarda el id y limpia el borrador", () => {
    const { result } = render();
    const onFinalized = wizardArgs.at(-1)?.onFinalized as (id: string) => void;
    act(() => { onFinalized("cot-9"); });
    expect(result.current.savedId).toBe("cot-9");
    expect(clearDraft).toHaveBeenCalledWith("u1", "org-1");
  });

  it("cerrar el success sólo limpia savedId (sin navegar)", () => {
    const { result } = render();
    const onFinalized = wizardArgs.at(-1)?.onFinalized as (id: string) => void;
    act(() => { onFinalized("cot-9"); });
    act(() => { result.current.cerrarSuccess(); });
    expect(result.current.savedId).toBeNull();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("closeSuccessAndGoTo limpia savedId y navega a la ruta exacta", () => {
    const { result } = render();
    act(() => { result.current.closeSuccessAndGoTo("/cotizaciones/cot-9?enviarProforma=1"); });
    expect(result.current.savedId).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith("/cotizaciones/cot-9?enviarProforma=1");
  });

  it("irAlListado navega a /cotizaciones", () => {
    const { result } = render();
    act(() => { result.current.irAlListado(); });
    expect(navigateSpy).toHaveBeenCalledWith("/cotizaciones");
  });

  it("el diálogo de plantilla abre y cierra por estado", () => {
    const { result } = render();
    expect(result.current.guardarPlantillaOpen).toBe(false);
    act(() => { result.current.setGuardarPlantillaOpen(true); });
    expect(result.current.guardarPlantillaOpen).toBe(true);
    act(() => { result.current.setGuardarPlantillaOpen(false); });
    expect(result.current.guardarPlantillaOpen).toBe(false);
  });

  it("expone organización y usuario vigentes para guardar la plantilla", () => {
    const { result } = render();
    expect(result.current.organizationId).toBe("org-1");
    expect(result.current.userId).toBe("u1");
    expect(result.current.canCrearEmbarqueDesdeCotizacion).toBe(true);
  });
});

describe("useNuevaCotizacionPageController — autosave y conflictos", () => {
  it("el autosave queda siempre habilitado en alta y guarda id/paso/costos/sello", () => {
    wizardState.cotizacionId = "cot-1";
    wizardState.currentStep = 3;
    render();
    expect(autosaveArgs.at(-1)).toMatchObject({
      enabled: true,
      cotizacionId: "cot-1",
      currentStep: 3,
      paused: false,
      userId: "u1",
      organizationId: "org-1",
    });
    expect(autosaveArgs.at(-1)).toHaveProperty("selloActual");
    expect(autosaveArgs.at(-1)).toHaveProperty("costosInternos");
    expect(autosaveArgs.at(-1)).toMatchObject({ conceptosUSD: [], conceptosMXN: [], tipoCambioUsd: 20.4 });
  });

  it("se pausa mientras se restaura el borrador", () => {
    draftRestore.restaurando = true;
    render();
    expect(autosaveArgs.at(-1)?.paused).toBe(true);
  });

  it("propaga el conflicto entre pestañas y su descarte", () => {
    conflicto.externo = true;
    const { result } = render();
    expect(result.current.conflictoExterno).toBe(true);
    act(() => { result.current.descartarConflicto(); });
    expect(descartarConflicto).toHaveBeenCalled();
  });

  it("propaga el conflicto de sello y su resincronización", () => {
    draftRestore.conflictoSello = true;
    const { result } = render();
    expect(result.current.conflictoSello).toBe(true);
    act(() => { result.current.handleResincronizar(); });
    expect(draftRestore.handleResincronizar).toHaveBeenCalled();
  });

  it("recargar por conflicto de sello usa la ruta de edición si hay id", () => {
    wizardState.cotizacionId = "cot-1";
    const { result } = render();
    act(() => { result.current.recargarPorConflictoSello(); });
    expect(navigateSpy).toHaveBeenCalledWith("/cotizaciones/cot-1/editar");
  });

  it("sin id, recargar cae al listado", () => {
    const { result } = render();
    act(() => { result.current.recargarPorConflictoSello(); });
    expect(navigateSpy).toHaveBeenCalledWith("/cotizaciones");
  });
});


describe("barrera de captura durante recuperación", () => {
  it("decisión pendiente congela autosave y escrituras del wizard", () => {
    draftRestore.pendienteBorrador = true;
    const { result } = render();
    expect(result.current.w.isPending).toBe(true);
    expect(autosaveArgs.at(-1)?.paused).toBe(true);
  });
  it("finalizar deshabilita autosave antes de que pueda revivir el draft borrado", () => {
    const { result } = render();
    const done = wizardArgs.at(-1)?.onFinalized as (id: string) => void;
    act(() => done("cot-1"));
    expect(autosaveArgs.at(-1)?.enabled).toBe(false);
    act(() => result.current.cerrarSuccess());
    expect(autosaveArgs.at(-1)?.enabled).toBe(false);
  });
});

describe("useNuevaCotizacionPageController — guard Pricing", () => {
  it("muestra la validación del enlace sin aplicar una tarifa combinada", () => {
    pricingPrefillState.estado = "error";
    pricingPrefillState.validacion = { estado: "validacion", mensaje: "Revisa la oportunidad en CRM." };
    const { result } = render("?tarifa=t1&oportunidad=opp-1&solicitud=sol-1&tarifaAlmacenaje=alm-1");
    expect(result.current.prefillTarifa).toEqual(pricingPrefillState.validacion);
    expect(prefillAlmacenajeMock.mock.calls.at(-1)?.[0]).toMatchObject({ enabled: false });
  });
  it("envía solicitud y deshabilita prefill prospecto paralelo", () => {
    render("?tarifa=t1&oportunidad=opp-1&solicitud=sol-1");
    expect(pricingPrefillArgs.at(-1)).toMatchObject({ solicitudId: "sol-1", oportunidadId: "opp-1", tarifaId: "t1", enabled: true });
    expect(prefillArgs.at(-1)).toMatchObject({ enabled: false });
  });
  it.each([
    ["", true, null, false, false],
    ["?tarifa=t1", true, null, true, false],
    ["?tarifa=t1&oportunidad=opp-1", true, null, true, true],
    ["?tarifa=t1", false, null, false, false],
    ["?tarifa=t1", true, "cot-1", false, false],
  ])("preserva el prefill para %s (permiso %s, cotización %s)", (search, permiso, cotizacionId, enabled, esperarOportunidad) => {
    draftRestore.permitePrefillProspecto = permiso;
    wizardState.cotizacionId = cotizacionId;
    render(search);
    expect(pricingPrefillArgs.at(-1)).toMatchObject({ enabled, oportunidadId: esperarOportunidad ? "opp-1" : null, organizationId: "org-1" });
  });
});


describe("cliente desde su ficha", () => {
  it("precarga el cliente disponible en la organización activa", () => {
    render("?cliente=cli-1");
    expect(wizardState.form.setValue).toHaveBeenCalledWith("clienteId", "cli-1",
      { shouldDirty: true, shouldValidate: true });
  });

  it.each(["?cliente=otra-organizacion", "?cliente=cli-1&plantilla=tpl"])(
    "conserva el contexto existente en %s", (query) => {
      render(query);
      expect(wizardState.form.setValue).not.toHaveBeenCalled();
    },
  );

  it("respeta la decisión de conservar un borrador", () => {
    draftRestore.permitePrefillProspecto = false;
    render("?cliente=cli-1");
    expect(wizardState.form.setValue).not.toHaveBeenCalled();
  });
});

describe("cliente especial después del prefill Pricing", () => {
  it.each(["inactivo", "cargando", "error", "captura-conservada"] as const)(
    "no fija el cliente mientras Pricing está %s", (estado) => {
      pricingPrefillState.estado = estado;
      render("?tarifa=t1&cliente=cli-1");
      expect(wizardState.form.setValue).not.toHaveBeenCalled();
    },
  );

  it("fija y valida el cliente sólo tras aplicar Pricing", () => {
    pricingPrefillState.estado = "cargando";
    const { rerender } = render("?tarifa=t1&cliente=cli-1");
    expect(wizardState.form.setValue).not.toHaveBeenCalled();
    pricingPrefillState.estado = "aplicado";
    rerender();
    expect(wizardState.form.setValue).toHaveBeenCalledWith(
      "clienteId", "cli-1", { shouldDirty: true, shouldValidate: true },
    );
    expect(wizardState.form.trigger).toHaveBeenCalledWith("clienteId");
    rerender();
    expect(wizardState.form.setValue).toHaveBeenCalledTimes(1);
  });
});

describe("Marítimo + Almacenaje combinado", () => {
  it("bloquea el prefill de almacenaje hasta que Pricing marítimo se aplique", () => {
    pricingPrefillState.estado = "cargando";
    const { rerender } = render("?tarifa=t1&solicitud=sol-1&tarifaAlmacenaje=alm-1");
    expect(prefillAlmacenajeMock.mock.calls.at(-1)?.[0]).toMatchObject({ enabled: false, tarifaId: "alm-1" });
    pricingPrefillState.estado = "aplicado";
    rerender();
    expect(prefillAlmacenajeMock.mock.calls.at(-1)?.[0]).toMatchObject({ enabled: true, tarifaId: "alm-1" });
  });
});
