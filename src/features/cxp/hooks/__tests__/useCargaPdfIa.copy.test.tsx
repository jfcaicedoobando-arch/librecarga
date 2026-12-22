import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCargaPdfIa } from "../useCargaPdfIa";
import { AUTH_ERROR_MESSAGES } from "@/constants/authMessages";

const mocks = vi.hoisted(() => ({ org: "A", parse: vi.fn(), notifyError: vi.fn(), notifySuccess: vi.fn() }));
vi.mock("@/features/cxp/services/parsePdfInvoice", () => ({ parsePdfInvoice: mocks.parse }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: mocks.notifyError, notifySuccess: mocks.notifySuccess }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: mocks.org }) }));
beforeEach(() => { vi.clearAllMocks(); mocks.org = "A"; });

describe("PDF: título legible, diagnóstico intacto", () => {
  it.each(["cambiar empresa", "quitar PDF", "cambiar PDF", "agotar tiempo"])("descarta respuestas al %s", async action => {
    vi.useFakeTimers();
    try {
      let resolve!: (v: unknown) => void;
      mocks.parse.mockReturnValueOnce(new Promise(r => { resolve = r; }));
      const onParsed = vi.fn();
      const { result, rerender } = renderHook(() => useCargaPdfIa({ categorias: [], onParsed }));
      act(() => result.current.handlePdf(new File(["%PDF"], "1.pdf")));
      let read!: Promise<void>;
      act(() => { read = result.current.procesar(); void result.current.procesar(); });
      expect(mocks.parse).toHaveBeenCalledOnce();
      const signal = mocks.parse.mock.calls[0][3];
      if (action === "cambiar empresa") { mocks.org = "B"; rerender(); }
      if (action === "quitar PDF") act(() => result.current.reset());
      if (action === "cambiar PDF") act(() => result.current.handlePdf(new File(["%PDF"], "2.pdf")));
      if (action === "agotar tiempo") await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(signal.aborted).toBe(true);
      await act(async () => { resolve({ cfdi: {} }); await read; });
      expect(result.current.loading).toBe(false);
      expect(onParsed).not.toHaveBeenCalled();
      expect(mocks.notifySuccess).not.toHaveBeenCalled();
      expect(mocks.notifyError).toHaveBeenCalledTimes(action === "agotar tiempo" ? 1 : 0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["parse-invoice-pdf respondió HTTP 418", "Intenta de nuevo o usa Captura manual."],
    [AUTH_ERROR_MESSAGES.sessionRefreshFailed, AUTH_ERROR_MESSAGES.sessionRefreshFailed],
    [AUTH_ERROR_MESSAGES.sessionRequired("procesar la factura PDF"), "Debes iniciar sesión"],
  ])("presenta %s sin perder la excepción original", async (message, description) => {
    const error = new Error(message);
    mocks.parse.mockRejectedValue(error);
    const onParsed = vi.fn();
    const { result } = renderHook(() => useCargaPdfIa({ categorias: [], onParsed }));
    act(() => result.current.handlePdf(new File(["%PDF"], "factura-mock.pdf", { type: "application/pdf" })));
    await act(async () => { await result.current.procesar(); });
    const options = mocks.notifyError.mock.calls.at(-1)?.[1];
    expect(options.title).toBe("No se pudo leer la factura PDF");
    expect(options.description).toContain(description);
    expect(options.error).toBe(error);
    expect(onParsed).not.toHaveBeenCalled();
    expect(mocks.notifySuccess).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });
});
