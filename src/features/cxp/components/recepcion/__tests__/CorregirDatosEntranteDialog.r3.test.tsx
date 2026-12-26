/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";

const corregirMutateAsync = vi.fn();
const formState = vi.hoisted(() => ({ conceptosSeleccionados: [] as Array<{ conceptoId: string; monto: number }>, forceNullClose: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return formState.forceNullClose ? null : real; } };
});

vi.mock("@/features/cxp/hooks", () => ({
  useCorregirDatosEntrante: () => ({ mutateAsync: (...a: unknown[]) => corregirMutateAsync(...a), isPending: false }),
  useCorregirEntranteForm: () => ({
    proveedor: { id: "prov-1", nombre: "Prov" },
    setProveedor: vi.fn(),
    montoDeclarado: 100,
    setMontoDeclarado: vi.fn(),
    monedaDeclarada: "MXN",
    setMonedaDeclarada: vi.fn(),
    nota: "ok",
    setNota: vi.fn(),
    sinCostoCapturado: false,
    marcarSinCosto: vi.fn(),
    conceptos: {},
    conceptosSeleccionados: formState.conceptosSeleccionados,
    toggleConcepto: vi.fn(),
    setMontoConcepto: vi.fn(),
    usarSumaSugerida: vi.fn(),
    isDirty: true,
    listo: true,
  }),
}));
vi.mock("@/features/embarques/hooks/useEmbarqueQueries", () => ({
  useCostosProveedorEmbarque: () => ({ data: {}, isLoading: false }),
  useConceptosProveedorEmbarque: () => ({ data: [], isLoading: false }),
}));
vi.mock("@/features/embarques", () => ({
  ConceptosSugeridosEntrante: () => <div />,
  NotaContabilidadCampo: () => <div />,
  SeccionProveedorEntrante: () => <div />,
  VerificacionMontoEntrante: () => <div />,
}));

import { CorregirDatosEntranteDialog } from "../CorregirDatosEntranteDialog";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("CorregirDatosEntranteDialog (FIN-M10)", () => {
  it("captura rechazo de mutateAsync sin cerrar el diálogo", async () => {
    const onOpenChange = vi.fn();
    corregirMutateAsync.mockRejectedValueOnce(new Error("corregir fail"));
    render(
      <CorregirDatosEntranteDialog
        row={{ id: "e1", embarque_id: "emb-1", nombre_archivo: "f.pdf" } as never}
        onOpenChange={onOpenChange}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Guardar cambios/i }));
    });
    expect(corregirMutateAsync).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("mapea conceptos seleccionados y cierra el diálogo cuando mutateAsync resuelve", async () => {
    const onOpenChange = vi.fn();
    formState.conceptosSeleccionados = [{ conceptoId: "c1", monto: 100 }];
    corregirMutateAsync.mockResolvedValueOnce(undefined);
    render(
      <CorregirDatosEntranteDialog
        row={{ id: "e1", embarque_id: "emb-1", nombre_archivo: "f.pdf" } as never}
        onOpenChange={onOpenChange}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Guardar cambios/i }));
    });
    expect(corregirMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ conceptos: [{ conceptoId: "c1", monto: 100 }] }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    formState.conceptosSeleccionados = [];
  });

  it("CorregirDatosEntranteDialog cierra con Cancelar mediante fallback sin contexto", () => {
    const onOpenChange = vi.fn();
    formState.forceNullClose = true;
    try {
      render(
        <CorregirDatosEntranteDialog
          row={{ id: "e1", embarque_id: "emb-1", nombre_archivo: "f.pdf" } as never}
          onOpenChange={onOpenChange}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    } finally {
      formState.forceNullClose = false;
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
