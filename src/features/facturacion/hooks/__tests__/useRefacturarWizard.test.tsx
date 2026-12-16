import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const orgState = vi.hoisted(() => ({ organizationId: "org-1" as string | null }));
const permState = vi.hoisted(() => ({ role: "contador" as string | null }));
const refactState = vi.hoisted(() => ({
  paso: 1,
  caso: null as Record<string, unknown> | null,
  pagos: [] as unknown[],
  facturaNueva: null as Record<string, unknown> | null,
  estadoFacturaNueva: null as string | null,
  original: null as Record<string, unknown> | null,
  abrir: { isPending: false },
  avanzar: { isPending: false },
  reasignar: { isPending: false },
  cerrar: { isPending: false },
}));
const clientesState = vi.hoisted(() => ({
  data: [
    {
      id: "cli-dest",
      nombre: "Cliente Destino SA",
      razon_social: "Cliente Destino SA de CV",
      rfc: "CDE010101AAA",
      regimen_fiscal: "601",
      cp: "06600",
      uso_cfdi_default: "G03",
    },
  ],
}));
const consistenciaState = vi.hoisted(() => ({
  data: null as { hallazgos?: Array<{ mensaje: string }> } | null,
  isFetching: false,
}));
const accionesMock = vi.hoisted(() => vi.fn((_args?: unknown) => ({ onAbrir: vi.fn(), onAvanzar: vi.fn() })));

vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => orgState }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => permState }));
vi.mock("@/features/facturacion/hooks/useRefacturacion", () => ({
  useRefacturacion: () => refactState,
}));
vi.mock("@/features/facturacion/hooks/useClientesFiscalOpts", () => ({
  useClientesFiscalOpts: () => clientesState,
}));
vi.mock("@/features/facturacion/hooks/useRefacturacionConsistencia", () => ({
  useRefacturacionConsistencia: () => consistenciaState,
}));
vi.mock("@/features/facturacion/hooks/useRefacturarAcciones", () => ({
  useRefacturarAcciones: (args: unknown) => accionesMock(args),
}));

import { useRefacturarWizard } from "@/features/facturacion/hooks/useRefacturarWizard";

describe("useRefacturarWizard", () => {
  beforeEach(() => {
    orgState.organizationId = "org-1";
    permState.role = "contador";
    refactState.paso = 1;
    refactState.caso = null;
    refactState.pagos = [];
    refactState.facturaNueva = null;
    refactState.estadoFacturaNueva = null;
    refactState.original = null;
    refactState.abrir = { isPending: false };
    refactState.avanzar = { isPending: false };
    refactState.reasignar = { isPending: false };
    refactState.cerrar = { isPending: false };
    consistenciaState.data = null;
    consistenciaState.isFetching = false;
    accionesMock.mockClear();
  });

  it("useRefacturarWizard refleja permisos de contador vs rol sin permiso de refacturación", () => {
    const { result } = renderHook(() => useRefacturarWizard("fac-1", true, vi.fn()));
    expect(result.current.puedeOperar).toBe(true);
    expect(result.current.bloqueoPermiso).toBeNull();

    permState.role = "operador";
    const { result: r2 } = renderHook(() => useRefacturarWizard("fac-1", true, vi.fn()));
    expect(r2.current.puedeOperar).toBe(false);
    expect(r2.current.bloqueoPermiso).toBeTruthy();
  });

  it("useRefacturarWizard hidrata estado desde un caso persistido al abrir y calcula clienteDestinoNombre", () => {
    refactState.caso = {
      id: "caso-1",
      cliente_destino_id: "cli-dest",
      ruta_fiscal: "01",
      motivo: "Cambio de RFC",
      pago_original_id: "pago-1",
      pago_nuevo_id: null,
      factura_nueva_id: "fac-2",
    };

    const { result } = renderHook(() => useRefacturarWizard("fac-1", true, vi.fn()));
    expect(result.current.clienteDestinoId).toBe("cli-dest");
    expect(result.current.rutaFiscal).toBe("01");
    expect(result.current.motivo).toBe("Cambio de RFC");
    expect(result.current.pagoSeleccionadoId).toBe("pago-1");
    expect(result.current.clienteDestinoNombre).toBe("Cliente Destino SA");
    expect(result.current.yaReasignado).toBe(false);
  });

  it("mantiene el paso 5 abierto tras un traslado parcial y descarta la selección ya movida", () => {
    refactState.paso = 5;
    refactState.caso = { id: "caso", cliente_destino_id: "cli-dest", ruta_fiscal: "02",
      motivo: "Receptor", pago_original_id: "p1", pago_nuevo_id: "nuevo-1", factura_nueva_id: "fac-2" };
    refactState.estadoFacturaNueva = "vigente";
    refactState.facturaNueva = { id: "fac-2", estado: "Emitida", uuid_fiscal: "uuid", deleted_at: null };
    refactState.pagos = [{ id: "p2", monto: 40, monto_aplicado_factura: 40, moneda: "MXN" }];
    const { result, rerender } = renderHook(() => useRefacturarWizard("fac-1", true, vi.fn()));
    expect(result.current.yaReasignado).toBe(false);
    expect(result.current.pagoSeleccionadoId).toBeNull();
    expect(result.current.bloqueo).toMatch(/Selecciona el pago/);
    act(() => result.current.setPagoSeleccionadoId("p2"));
    expect(result.current.bloqueo).toBeNull();
    expect(accionesMock).toHaveBeenLastCalledWith(expect.objectContaining({ pagoSeleccionadoId: "p2", yaReasignado: false }));
    refactState.pagos = [];
    rerender();
    expect(result.current.yaReasignado).toBe(true);
  });

  it("useRefacturarWizard siembra ordenante automático y respeta edición manual posterior", () => {
    refactState.caso = {
      id: "caso-2",
      cliente_destino_id: "cli-dest",
      ruta_fiscal: "02",
      motivo: "Error razón social",
      pago_original_id: null,
      pago_nuevo_id: "pago-nuevo-1",
      factura_nueva_id: "fac-2",
    };
    refactState.facturaNueva = {
      id: "fac-2",
      numero: "F-2",
      cliente_nombre: "Receptor Vivo SA",
      rfc_cliente: "RVI020202BBB",
    };

    const { result, rerender } = renderHook(
      ({ open }) => useRefacturarWizard("fac-1", open, vi.fn()),
      { initialProps: { open: true } },
    );

    expect(result.current.ordenanteNombre).toBe("Receptor Vivo SA");
    expect(result.current.ordenanteRfc).toBe("RVI020202BBB");
    expect(result.current.yaReasignado).toBe(true);

    act(() => {
      result.current.setOrdenanteNombre("Ordenante Manual");
      result.current.setOrdenanteRfc("OMA030303CCC");
    });
    rerender({ open: true });

    expect(result.current.ordenanteNombre).toBe("Ordenante Manual");
    expect(result.current.ordenanteRfc).toBe("OMA030303CCC");
  });

  it("useRefacturarWizard propaga accionPendiente y hallazgos de consistencia al contexto de pasos", () => {
    refactState.paso = 3;
    refactState.avanzar = { isPending: true };
    consistenciaState.data = { hallazgos: [{ mensaje: "UUID nuevo pendiente" }] };
    consistenciaState.isFetching = true;

    const { result } = renderHook(() => useRefacturarWizard("fac-1", true, vi.fn()));
    expect(result.current.accionPendiente).toBe(true);
    expect(result.current.consistenciaCargando).toBe(true);
    expect(accionesMock).toHaveBeenCalledWith(
      expect.objectContaining({ facturaId: "fac-1", puedeOperar: true }),
    );
  });
});
