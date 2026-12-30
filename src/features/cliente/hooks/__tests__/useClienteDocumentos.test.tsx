import { expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { createWrapper } from "@/test/utils/queryWrapper";
import { clientes } from "@/features/cliente/queryKeys";
import { useEliminarDocumentoCliente, useSubirDocumentoCliente } from "../useClienteDocumentos";

const feedback = vi.hoisted(() => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));
vi.mock("@/lib/ui/appFeedback", () => feedback);
vi.mock("@/features/cliente/services/clienteDocumentos", () => ({
  subirDocumentoCliente: vi.fn(async () => { throw new Error("  "); }),
  eliminarDocumentoCliente: vi.fn(async () => undefined),
}));

it("avisa de un error de alta sin mensaje y sólo invalida la caché al confirmar la baja", async () => {
  const { result } = renderHook(() => ({
    qc: useQueryClient(),
    subir: useSubirDocumentoCliente("c1"),
    eliminar: useEliminarDocumentoCliente("c1"),
  }), { wrapper: createWrapper() });
  const invalidar = vi.spyOn(result.current.qc, "invalidateQueries");
  await expect(result.current.subir.mutateAsync({
    clienteId: "c1", organizationId: "org-a", tipo: "Otro", archivo: new File(["x"], "a.pdf"),
  })).rejects.toThrow();
  expect(feedback.notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({
    method: "UPLOAD_CLIENTE_DOCUMENTO", title: "No se pudo subir el documento",
    description: "Intenta de nuevo o revisa el formato del archivo.",
  }));
  expect(invalidar).not.toHaveBeenCalled();
  await result.current.eliminar.mutateAsync({ id: "d1", archivo: "clientes/c1/a.pdf" });
  expect(feedback.notifySuccess).toHaveBeenCalledWith(undefined, { title: "Documento eliminado del expediente" });
  expect(invalidar).toHaveBeenCalledExactlyOnceWith({ queryKey: clientes.documentos("c1") });
});
