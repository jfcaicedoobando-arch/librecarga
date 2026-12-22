import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ChangeEvent } from "react";
import { expect, it, vi } from "vitest";
import { ImportacionRevisionDialog } from "../ImportacionRevisionDialog";
import { useImportarEstadoCuenta } from "../../hooks/useImportarEstadoCuenta";
import { clasificarRevisionImportacion } from "../../domain/import/revisionImportacion";

const { rpc, anterior, lectura } = vi.hoisted(() => {
  vi.stubEnv("VITE_CONCILIACION_2027", "true");
  vi.stubEnv("VITE_SUPABASE_URL", "http://lc.localhost:58531");
  return { rpc: vi.fn(), anterior: vi.fn(), lectura: vi.fn() };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ isCurrent: () => true }) }));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyInfo: vi.fn(),
  notifyWarning: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("@/features/tesoreria/hooks", () => ({
  useImportarMovimientos: () => ({ mutateAsync: anterior, isPending: false }),
}));
vi.mock("@/features/tesoreria/services/revisionImportacion", () => ({ revisarImportacion: lectura }));
vi.mock("@/features/tesoreria/domain/import/bbva", () => ({
  parseEstadoCuentaBBVA: () => ({
    movimientos: [fila],
    sinImporte: 0,
    ilegibles: [],
  }),
}));
const fila = {
  fecha: "2027-02-05",
  concepto: "Orden",
  referencia: "P-23",
  cargo: 202,
  abono: 0,
  saldo: 18,
  hash_dedupe: "P23",
};
it("desde la selección del estado hasta su recepción conserva el original sin invocar el importador monetario", async () => {
  lectura.mockResolvedValue({
    cuenta: { id: "cta", alias: "Operativa", moneda: "USD", banco: "BBVA" },
    resumen: clasificarRevisionImportacion([fila], new Set(), []),
  });
  rpc.mockResolvedValue({ data: { nuevas: 1, repetidas: 0 } });
  const archivo = new File(["ABC"], "estado.csv", { type: "text/csv" });
  const campo = document.createElement("input");
  Object.defineProperty(campo, "files", { value: [archivo] });
  const { result } = renderHook(() => useImportarEstadoCuenta("cta"));
  await act(async () => result.current.handleFile({ target: campo } as ChangeEvent<HTMLInputElement>));
  expect(result.current.revision?.original).toBe(archivo);
  expect(rpc).not.toHaveBeenCalled();
  const cancelar = vi.fn();
  render(
    <ImportacionRevisionDialog
      revision={result.current.revision}
      confirmando={false}
      onCancel={cancelar}
      onConfirm={() => void result.current.confirmarRevision()}
    />,
  );
  expect(screen.getByText(/Recibir estado bancario/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Guardar evidencia" }));
  await waitFor(() => expect(result.current.recibido?.mes).toBe("2027-02"));
  expect(result.current.revision).toBeNull();
  expect(anterior).not.toHaveBeenCalled();
  expect(rpc.mock.calls[0][1]).toMatchObject({
    p_cuenta: "cta",
    p_accion: "recibir",
    p_datos: { archivo: "estado.csv", original: "QUJD", filas: [fila] },
  });
});
