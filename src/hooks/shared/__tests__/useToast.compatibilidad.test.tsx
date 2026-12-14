// @vitest-environment jsdom
import { act, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, useToast } from "../useToast";
import { Toaster } from "@/components/ui/sonner";
import { notifyWarning } from "@/lib/ui/appFeedback";
import { buildErrorReport } from "@/lib/ui/errorReport";
import { clearErrorReports } from "@/lib/diagnostics/errorDetailsStore";
import { invalidateErrorReportScopes } from "@/lib/diagnostics/errorReportScope";

const provider = vi.hoisted(() => Object.assign(vi.fn(() => 31), {
  success: vi.fn(() => 32), error: vi.fn(() => 33), warning: vi.fn(
    (_title: string, _options: { action: { label: string; onClick: () => void } }) => 34,
  ),
  dismiss: vi.fn(),
}));
const open = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: provider, Toaster: () => null }));
vi.mock("@/lib/contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "dark" }) }));
vi.mock("@/lib/diagnostics/errorDetailsStore", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/diagnostics/errorDetailsStore")>(),
  openErrorReport: open,
}));

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => clearErrorReports());

describe("Avisos para consumidores anteriores y actuales", () => {
  it("mantiene el id, el cierre individual y la duración del mensaje", () => {
    const { result } = renderHook(() => useToast());
    const message = result.current.toast({ title: 47, description: "Confirmado", duration: 800 });
    expect(provider).toHaveBeenCalledWith("47", expect.objectContaining({ description: "Confirmado", duration: 800 }));
    expect(message.id).toBe("31");
    message.update();
    message.dismiss();
    expect(provider.dismiss).toHaveBeenCalledWith(31);
    result.current.dismiss("solicitud");
    expect(provider.dismiss).toHaveBeenLastCalledWith("solicitud");
    expect(result.current.toasts).toEqual([]);
  });

  it("conserva la severidad y no muestra HTML ni nodos arbitrarios", () => {
    toast({ variant: "success", title: "Guardado", description: <span>Otro</span> });
    expect(provider.success).toHaveBeenCalledWith("Guardado", expect.objectContaining({ description: undefined }));
    toast({ variant: "destructive", title: "Error", description: "<html>falló</html>" });
    expect(provider.error).toHaveBeenCalledWith("Error", expect.objectContaining({
      description: expect.not.stringContaining("<html>"), duration: Infinity,
      action: expect.objectContaining({ label: "Ver detalles" }),
    }));
  });

  it("una advertencia de ambas rutas comparte el id de deduplicación y el diagnóstico", () => {
    const options = { title: "Periodo parcial", description: "Sin comprobante", duration: 7000 };
    const message = toast({ ...options, variant: "warning" });
    notifyWarning(undefined, options);
    expect(message.id).toBe("34");
    expect(provider.warning).toHaveBeenCalledTimes(2);
    for (const [title, controls] of provider.warning.mock.calls) {
      expect(title).toBe(options.title);
      expect(controls).toMatchObject({ id: "warn-Periodo parcial", duration: 7000, action: { label: "Ver detalles" } });
      controls.action.onClick();
      expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ description: options.description }));
    }
  });

  it("conserva el diagnóstico suministrado para una advertencia persistente", () => {
    const debug = buildErrorReport({ title: "Validación", method: "PRUEBA" });
    toast({ variant: "warning", title: "Revisar", debug });
    const controls = provider.warning.mock.calls[0]?.[1];
    expect(controls).toMatchObject({ duration: Infinity });
    controls?.action.onClick();
    expect(open).toHaveBeenCalledWith(debug);
  });

  it("el proveedor quita todos los avisos al cambiar el ámbito y libera la suscripción", () => {
    const { unmount } = render(<Toaster />);
    act(() => invalidateErrorReportScopes());
    expect(provider.dismiss).toHaveBeenCalledWith(undefined);
    unmount();
    act(() => invalidateErrorReportScopes());
    expect(provider.dismiss).toHaveBeenCalledTimes(1);
  });
});
