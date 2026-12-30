/**
 * Tests de branch coverage para useEmbarqueEstadoActions.
 * Cubre las ramas que el suite base no toca: bloqueo por docs, gate de cierre
 * (rol y checklist), confirmaciones, sync auto de estado, error en reabrir,
 * y conteo de conceptos sin proforma.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { CERRAR_EMBARQUE, FINANCE, OPERATIONS, TENANT_ADMINS, hasRole } from "@/lib/access/permissionMatrix";
import { createWrapper } from "@/test/utils/queryWrapper";
import type { AppRole } from "@/types/appRole";
import type { DocsFaltantesParaEstado } from "../useDocsFaltantesParaEstado";

const h = vi.hoisted(() => ({
  avanzar: vi.fn(),
  reabrir: vi.fn(),
  sync: vi.fn(),
  calcEstado: vi.fn(),
  conceptos: [] as Array<{ estado_facturacion: string }>,
  docs: { faltantes: [], bloqueante: false, loading: false } as DocsFaltantesParaEstado,
  perms: { isAdmin: false, canCerrarEmbarque: false, canEditFinance: false, canEditOperations: false, isSuperAdmin: false },
  validacion: { data: undefined as undefined | { puede_cerrar: boolean } },
  sonnerSuccess: vi.fn(),
  sonnerError: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
  notifyWarning: vi.fn(),
  registrar: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: h.sonnerSuccess, error: h.sonnerError, warning: vi.fn(), info: vi.fn(), message: vi.fn() },
}));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u-1", email: "u@x.com" } }),
}));
vi.mock("@/hooks/shared", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/features/auditoria", () => ({ useRegistrarActividad: () => ({ mutate: h.registrar }) }));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: (...args: unknown[]) => h.notifyError(...args),
  notifySuccess: (...args: unknown[]) => h.notifySuccess(...args),
  notifyWarning: (...args: unknown[]) => h.notifyWarning(...args),
}));
vi.mock("@/features/embarques/hooks/useEmbarques", () => ({
  useAvanzarEstadoEmbarque: () => ({ mutateAsync: h.avanzar, isPending: false }),
  useReabrirEmbarque: () => ({ mutateAsync: h.reabrir, isPending: false }),
  useSyncEstadoEmbarque: () => ({ mutate: h.sync }),
  calcularEstadoEmbarque: (...args: unknown[]) => h.calcEstado(...args),
}));
vi.mock("@/features/embarques/hooks/useEmbarqueQueries", () => ({
  useEmbarqueConceptosVenta: () => ({ data: h.conceptos }),
}));
// This hook queries Supabase when an id is present; keep these unit tests local.
vi.mock("@/features/embarques/hooks/useContenedoresEmbarque", () => ({
  useContenedoresEmbarque: () => ({ data: [] }),
}));
vi.mock("@/features/embarques/hooks/useDocsFaltantesParaEstado", () => ({
  useDocsFaltantesParaEstado: () => h.docs,
  esEstadoBloqueante: () => h.docs.bloqueante,
}));
vi.mock("@/features/embarques/hooks/useCierreEmbarque", () => ({
  useValidacionCierre: () => h.validacion,
}));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => h.perms,
}));

import { useEmbarqueEstadoActions } from "../useEmbarqueEstadoActions";

type EmbarqueArg = Parameters<typeof useEmbarqueEstadoActions>[0];
const base = {
  id: "e-1", modo: "Marítimo", tipo: "FCL",
  etd: null, eta: null, estado: "Confirmado", expediente: "EXP-001",
} as unknown as EmbarqueArg & { estado: string };

function renderH(emb: Partial<typeof base> = {}, id: string | undefined = "e-1") {
  return renderHook(
    () => useEmbarqueEstadoActions({ ...base, ...emb } as EmbarqueArg, id),
    { wrapper: createWrapper() },
  );
}

function permisosDeRol(role: AppRole | null) {
  return {
    isAdmin: hasRole(TENANT_ADMINS, role),
    canCerrarEmbarque: hasRole(CERRAR_EMBARQUE, role),
    canEditFinance: hasRole(FINANCE, role),
    canEditOperations: hasRole(OPERATIONS, role),
    isSuperAdmin: role === "super_admin",
  };
}

beforeEach(() => {
  h.avanzar.mockReset().mockResolvedValue({});
  h.reabrir.mockReset().mockResolvedValue({});
  h.sync.mockReset();
  h.calcEstado.mockReset().mockImplementation((_m, _t, _e, _a, estado) => estado);
  h.conceptos = [];
  h.docs = { faltantes: [], bloqueante: false, loading: false };
  h.perms = permisosDeRol(null);
  h.validacion = { data: undefined };
  h.sonnerSuccess.mockReset(); h.sonnerError.mockReset();
  h.notifyError.mockReset(); h.notifySuccess.mockReset(); h.notifyWarning.mockReset();
  h.registrar.mockReset();
});

describe("useEmbarqueEstadoActions — early returns", () => {
  it("handleAvanzarEstado no hace nada si no hay embarque", async () => {
    const { result } = renderHook(
      () => useEmbarqueEstadoActions(undefined, "e-1"),
      { wrapper: createWrapper() },
    );
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it("handleAvanzarEstado no hace nada si siguiente=null (estado Cerrado)", async () => {
    const { result } = renderH({ estado: "Cerrado" });
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it("handleReabrir no hace nada si no hay id", async () => {
    const { result } = renderHook(
      () => useEmbarqueEstadoActions({ ...base } as EmbarqueArg, undefined),
      { wrapper: createWrapper() },
    );
    await act(async () => { await result.current.handleReabrir("Motivo de prueba suficientemente largo"); });
    expect(h.reabrir).not.toHaveBeenCalled();
  });
});

describe("useEmbarqueEstadoActions — candado de documentos", () => {
  it("espera documentos verificables para avanzar o confirmar un aviso abierto", async () => {
    h.docs = { faltantes: ["X"], bloqueante: false, loading: false };
    const { result, rerender } = renderH();
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(result.current.warnDocsOpen).toBe(true);

    h.docs = { ...h.docs, sinVerificar: { estado: "error", reintentar: vi.fn() } };
    rerender();
    await act(async () => { await result.current.confirmarAvanceConDocsPendientes(); });
    expect(result.current.warnDocsOpen).toBe(true);
    expect(h.avanzar).not.toHaveBeenCalled();

    h.docs = { ...h.docs, sinVerificar: { estado: "consultando" } };
    rerender();
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(h.avanzar).not.toHaveBeenCalled();

    h.docs = { ...h.docs, sinVerificar: undefined };
    rerender();
    await act(async () => { await result.current.confirmarAvanceConDocsPendientes(); });
    expect(h.avanzar).toHaveBeenCalledOnce();
  });

  it("bloquea la confirmación de cierre aun con su checklist aprobado si no hay verificación documental", async () => {
    h.perms = permisosDeRol("coordinador_logistico");
    h.validacion = { data: { puede_cerrar: true } };
    h.docs.sinVerificar = { estado: "consultando" };
    const { result } = renderH({ estado: "Por liquidar" });
    await act(async () => { await result.current.confirmarCierreSinProforma(); });
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it("abre blockDocsOpen cuando docs son bloqueantes y faltan", async () => {
    h.docs = { faltantes: ["BL"], bloqueante: true, loading: false };
    const { result } = renderH();
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(result.current.blockDocsOpen).toBe(true);
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it("abre warnDocsOpen cuando faltan docs no bloqueantes", async () => {
    h.docs = { faltantes: ["X"], bloqueante: false, loading: false };
    const { result } = renderH();
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(result.current.warnDocsOpen).toBe(true);
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it("confirmarAvanceConDocsPendientes cierra warn y avanza", async () => {
    h.docs = { faltantes: ["X"], bloqueante: false, loading: false };
    const { result } = renderH();
    await act(async () => { await result.current.confirmarAvanceConDocsPendientes(); });
    await waitFor(() => expect(h.avanzar).toHaveBeenCalledTimes(1));
    expect(result.current.warnDocsOpen).toBe(false);
  });

  it("ejecutarAvance abre blockDocsOpen cuando backend devuelve documentos_faltantes", async () => {
    h.avanzar.mockRejectedValueOnce(new Error("documentos_faltantes: BL,Packing"));
    const { result } = renderH();
    await act(async () => { await result.current.handleAvanzarEstado(); });
    await waitFor(() => expect(result.current.blockDocsOpen).toBe(true));
    expect(h.notifyError).not.toHaveBeenCalled();
  });
});

describe("useEmbarqueEstadoActions — gate de cierre", () => {
  it("gate_cierre por rol: contador puede editar finanzas pero no cerrar", async () => {
    h.perms = permisosDeRol("contador");
    h.validacion = { data: { puede_cerrar: true } };
    const { result } = renderH({ estado: "Por liquidar" });
    expect(result.current.cierreEsSiguiente).toBe(true);
    expect(result.current.rolPuedeCerrar).toBe(false);
    expect(result.current.cierreMotivoBloqueo).toBe("rol");
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(h.notifyError).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        method: "GATE_CERRAR_EMBARQUE",
        title: "El cierre corresponde a coordinación o gerencia de operaciones, o a administración.",
      }),
    );
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it.each(["coordinador_logistico", "gerente_operaciones"] as const)(
    "%s puede cerrar cuando el checklist está completo",
    async (role) => {
      h.perms = permisosDeRol(role);
      h.validacion = { data: { puede_cerrar: true } };
      const { result } = renderH({ estado: "Por liquidar" });
      expect(result.current.cierrePuedeAvanzar).toBe(true);
      await act(async () => { await result.current.handleAvanzarEstado(); });
      expect(h.avanzar).toHaveBeenCalledWith(expect.objectContaining({ nuevoEstado: "Cerrado" }));
    },
  );

  it("gate_cierre por checklist: coordinación tiene permiso y debe atender pendientes", async () => {
    h.perms = permisosDeRol("coordinador_logistico");
    h.validacion = { data: { puede_cerrar: false } };
    const { result } = renderH({ estado: "Por liquidar" });
    expect(result.current.cierreMotivoBloqueo).toBe("checklist");
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it("admin debe revisar el checklist incompleto desde la cabecera", async () => {
    h.perms = permisosDeRol("admin_org");
    h.validacion = { data: { puede_cerrar: false } };
    const { result } = renderH({ estado: "Por liquidar" });
    expect(result.current.cierrePuedeAvanzar).toBe(false);
    expect(result.current.cierreMotivoBloqueo).toBe("checklist");
    await act(async () => { await result.current.handleAvanzarEstado(); });
    expect(h.avanzar).not.toHaveBeenCalled();
  });

  it("confirmarCierreSinProforma cierra dialog y dispara avance a Cerrado", async () => {
    h.perms = permisosDeRol("admin");
    const { result } = renderH({ estado: "Por liquidar" });
    await act(async () => { await result.current.confirmarCierreSinProforma(); });
    await waitFor(() => expect(h.avanzar).toHaveBeenCalledWith(
      expect.objectContaining({ nuevoEstado: "Cerrado" }),
    ));
    expect(result.current.warnCierreOpen).toBe(false);
  });
});

describe("useEmbarqueEstadoActions — sync automático", () => {
  it("espera a la consulta documental antes de sincronizar el arribo automático", async () => {
    h.perms = permisosDeRol("operador");
    h.calcEstado.mockReturnValue("Arribo");
    h.docs.sinVerificar = { estado: "consultando" };
    const { rerender } = renderH({ estado: "En Tránsito", fecha_llegada_real: "2026-10-10" });
    expect(h.sync).not.toHaveBeenCalled();
    h.docs.sinVerificar = undefined;
    rerender();
    await waitFor(() => expect(h.sync).toHaveBeenCalledOnce());
  });

  it("sincroniza sólo arribo respaldado por llegada real", async () => {
    h.perms = permisosDeRol("operador");
    h.calcEstado.mockReturnValue("Arribo");
    renderH({ estado: "En Tránsito", fecha_llegada_real: "2026-10-10" });
    await waitFor(() => expect(h.sync).toHaveBeenCalledWith(
      expect.objectContaining({ embarqueId: "e-1", nuevoEstado: "Arribo" }),
    ));
  });

  it("NO dispara sync cuando el calculado coincide con el actual", async () => {
    h.perms = permisosDeRol("admin");
    h.calcEstado.mockReturnValue("Confirmado");
    renderH({ estado: "Confirmado" });
    await new Promise((r) => setTimeout(r, 0));
    expect(h.sync).not.toHaveBeenCalled();
  });

  it("NO dispara sync cuando el usuario no tiene permisos (rol contador)", async () => {
    h.perms = permisosDeRol("contador");
    h.calcEstado.mockReturnValue("Arribo");
    renderH({ estado: "En Tránsito", fecha_llegada_real: "2026-10-10" });
    await new Promise((r) => setTimeout(r, 0));
    expect(h.sync).not.toHaveBeenCalled();
  });
});

describe("useEmbarqueEstadoActions — handleReabrir error y conceptos", () => {
  it("handleReabrir notifica error si mutateAsync rechaza", async () => {
    h.reabrir.mockRejectedValueOnce(new Error("nope"));
    const { result } = renderH({ estado: "Cerrado" });
    await act(async () => { await result.current.handleReabrir("Motivo de prueba suficientemente largo"); });
    await waitFor(() => expect(h.notifyError).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "HANDLE_REABRIR_EMBARQUE" }),
    ));
  });

  it("avanzar con pendiente=true avisa en proceso y omite bitácora, toast de éxito y reset", async () => {
    h.avanzar.mockResolvedValueOnce({ replay: false, pendiente: true });
    const { result } = renderH();
    let ok = true;
    await act(async () => { ok = await result.current.handleAvanzarEstado(); });
    expect(ok).toBe(false);
    expect(h.notifyWarning).toHaveBeenCalledWith(undefined, expect.objectContaining({ title: "Cambio de estado en proceso" }));
    expect(h.notifySuccess).not.toHaveBeenCalled();
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("avanzar con replay=true omite duplicar bitácora pero notifica éxito", async () => {
    h.avanzar.mockResolvedValueOnce({ replay: true, pendiente: false });
    const { result } = renderH();
    let ok = false;
    await act(async () => { ok = await result.current.handleAvanzarEstado(); });
    expect(ok).toBe(true);
    expect(h.registrar).not.toHaveBeenCalled();
    expect(h.notifySuccess).toHaveBeenCalled();
  });

  it("handleCancelar con pendiente=true avisa en proceso, omite bitácora y conserva requestId para el mismo motivo", async () => {
    h.avanzar.mockResolvedValueOnce({ replay: false, pendiente: true }).mockResolvedValueOnce({ replay: false, pendiente: false });
    const { result } = renderH();
    let ok = true;
    await act(async () => { ok = await result.current.handleCancelar("Motivo A"); });
    expect(ok).toBe(false);
    expect(h.notifyWarning).toHaveBeenCalledWith(undefined, expect.objectContaining({ title: "Cancelación en proceso" }));
    expect(h.notifySuccess).not.toHaveBeenCalled();
    expect(h.registrar).not.toHaveBeenCalled();
    const firstReqId = h.avanzar.mock.calls[0][0].requestId;
    await act(async () => { ok = await result.current.handleCancelar("Motivo A"); });
    expect(ok).toBe(true);
    expect(h.avanzar.mock.calls[1][0].requestId).toBe(firstReqId);
    expect(h.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: "cancelar_embarque" }));
  });

  it("handleCancelar con replay=true omite duplicar bitácora y cambia requestId al cambiar motivo", async () => {
    h.avanzar.mockRejectedValueOnce(new Error("red")).mockResolvedValueOnce({ replay: true, pendiente: false });
    const { result } = renderH();
    await act(async () => { expect(await result.current.handleCancelar("Motivo 1")).toBe(false); });
    const req1 = h.avanzar.mock.calls[0][0].requestId;
    await act(async () => { expect(await result.current.handleCancelar("Motivo 2")).toBe(true); });
    const req2 = h.avanzar.mock.calls[1][0].requestId;
    expect(req2).not.toBe(req1);
    expect(h.registrar).not.toHaveBeenCalled();
    expect(h.notifySuccess).toHaveBeenCalledWith(undefined, expect.objectContaining({ title: "Embarque cancelado" }));
  });

  it("conceptosSinProforma cuenta los que no están en_proforma", () => {
    h.conceptos = [
      { estado_facturacion: "en_proforma" },
      { estado_facturacion: "pendiente" },
      { estado_facturacion: "facturado" },
    ];
    const { result } = renderH();
    expect(result.current.conceptosSinProforma).toBe(2);
  });
});
