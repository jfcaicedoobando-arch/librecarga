// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorDetailsDialog } from "../ErrorDetailsDialog";
import { buildErrorReport } from "@/lib/ui/errorReport";
import { clearErrorReports, openErrorReport, rememberErrorReport, offerErrorRecovery } from "@/lib/diagnostics/errorDetailsStore";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";

beforeEach(() => { clearErrorReports(); });
afterEach(() => { cleanup(); clearErrorReports(); vi.restoreAllMocks(); });
const report = () => buildErrorReport({ title: "Costo no guardado", requestId: "backend-123", error: new Error("MOCK") });
function open() { const next = report(); rememberErrorReport(next); openErrorReport(next); render(<ErrorDetailsDialog />); }

describe("ErrorDetailsDialog", () => {
  it("usa un encabezado neutro para un diagnóstico de advertencia o éxito", () => {
    const notice = buildErrorReport({ title: "Importación parcial", context: { omitidos: 2 } });
    openErrorReport(notice);
    render(<ErrorDetailsDialog />);
    expect(screen.getByRole("heading", { name: "Detalles de la operación" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Detalles del error" })).not.toBeInTheDocument();
    expect((screen.getByRole("textbox", { name: "JSON de diagnóstico" }) as HTMLTextAreaElement).value).toContain("Importación parcial");
  });
  it("copies valid JSON with backend ID and reports success inside the dialog", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Copiar JSON" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("JSON copiado"));
    expect(JSON.parse(writeText.mock.calls[0][0]).requestId).toBe("backend-123");
  });
  it("keeps original JSON selectable with clipboard failure details and inline fallback", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("MOCK denied")) } });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Copiar JSON" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("cópialo manualmente"));
    const field = screen.getByRole("textbox", { name: "JSON de diagnóstico" }) as HTMLTextAreaElement;
    const json = JSON.parse(field.value);
    expect(json.requestId).toBe("backend-123");
    expect(json.clipboardError.message).toBe("MOCK denied");
    fireEvent.focus(field);
    expect(field.selectionEnd - field.selectionStart).toBe(field.value.length);
  });
  it("offers latest report after expiry and clears it when session scope changes", () => {
    render(<ErrorDetailsDialog />);
    const next = report();
    act(() => { rememberErrorReport(next); offerErrorRecovery(next); });
    // El recuperador permanece en bottom-4 right-4 por debajo de los modales z-50
    // para no tapar controles de header o acciones de formularios estrechos.
    expect(screen.getByRole("button", { name: "Ver último diagnóstico" })).toHaveClass("bottom-4", "right-4", "z-40");
    fireEvent.click(screen.getByRole("button", { name: "Ver último diagnóstico" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    act(() => setAuthSnapshot({ userId: "nuevo", email: null, organizationId: "otra", organizationName: null, role: null, effectiveRole: null }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver último diagnóstico" })).not.toBeInTheDocument();
  });
});
