import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MarcarRevisadosBulkDialog } from "../MarcarRevisadosBulkDialog";
import { revisionKey } from "../../hooks/revisiones/hash";
import type { HallazgoAuditoria } from "../../types";

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  reset: vi.fn(),
  forceNullClose: false,
  data: undefined as undefined | { ok: number; fail: number; errores: Array<{ id: string; expediente: string; mensaje: string }> },
}));

vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return {
    ...actual,
    useFormDialogCerrar: () => {
      const real = actual.useFormDialogCerrar();
      return mocks.forceNullClose ? null : real;
    },
  };
});

vi.mock("@/features/auditoria/hooks/useMarcarRevisadosBulk", () => ({
  useMarcarRevisadosBulk: () => ({ ...mocks, isPending: false }),
}));

it("reintenta solo el hallazgo fallido, incluso cuando comparte expediente", async () => {
  const revisado: HallazgoAuditoria = {
    embarque_id: "emb-1",
    expediente: "EMB-QA",
    cliente_nombre: "Cliente QA",
    modo: "Marítimo",
    estado: "Confirmado",
    eta: null,
    regla: "fechas",
    severidad: "alto",
    detalle: "Validar ETA",
    documentos_faltantes: [],
  };
  const pendiente = { ...revisado, detalle: "Validar ETD" };
  mocks.mutateAsync.mockResolvedValueOnce({
    ok: 1,
    fail: 1,
    errores: [{ id: revisionKey(pendiente), expediente: pendiente.expediente, mensaje: "Fallo temporal" }],
  }).mockResolvedValueOnce({ ok: 1, fail: 0, errores: [] });
  const onSuccess = vi.fn();

  render(<MarcarRevisadosBulkDialog
    open hallazgos={[revisado, pendiente]} onOpenChange={vi.fn()} onSuccess={onSuccess}
  />);
  fireEvent.change(screen.getByRole("textbox", { name: /Acción tomada/ }), { target: { value: "Verificado" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar (2)" }));

  fireEvent.click(await screen.findByRole("button", { name: "Reintentar pendientes (1)" }));
  expect(mocks.mutateAsync).toHaveBeenNthCalledWith(1, {
    hallazgos: [revisado, pendiente], accionTomada: "Verificado",
  });
  expect(mocks.mutateAsync).toHaveBeenNthCalledWith(2, {
    hallazgos: [pendiente], accionTomada: "Verificado",
  });
  await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
});

it("MarcarRevisadosBulkDialog cierra el diálogo al presionar Cancelar", () => {
  mocks.forceNullClose = true;
  const onOpenChange = vi.fn();
  render(<MarcarRevisadosBulkDialog open hallazgos={[]} onOpenChange={onOpenChange} onSuccess={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  mocks.forceNullClose = false;
});

it("MarcarRevisadosBulkDialog muestra Alert destructivo cuando hay errores", () => {
  mocks.data = {
    ok: 1,
    fail: 1,
    errores: [{ id: "err-1", expediente: "EMB-ERR", mensaje: "Fallo temporal" }],
  };
  render(<MarcarRevisadosBulkDialog open hallazgos={[]} onOpenChange={vi.fn()} onSuccess={vi.fn()} />);
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("1 revisados · 1 pendientes");
  expect(alert).toHaveTextContent("EMB-ERR · Fallo temporal");
  mocks.data = undefined;
});
