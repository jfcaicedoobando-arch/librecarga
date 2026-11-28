import { registerSessionCache } from "@/lib/auth/sessionCacheRegistry";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OrganizationProvider, useOrganization } from "../OrganizationContext";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { buildErrorReport } from "@/lib/ui/errorReport";
import { isCurrentErrorReport } from "@/lib/diagnostics/errorReportScope";

const orgs = [
  { id: "org-a", nombre: "Alfa Logistics", rfc: "AAA", logo_url: null, plan: "basic", activo: true },
  { id: "org-b", nombre: "Beta Cargo", rfc: "BBB", logo_url: null, plan: "basic", activo: true },
];

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "sa-1" },
    role: "super_admin",
    organizationId: null,
    organization: null,
    loading: false,
  }),
}));
const setSuperAdminOrg = vi.fn(async (_id: string | null) => undefined);
const getSuperAdminOrg = vi.fn<() => Promise<string | null>>();
vi.mock("@/services/organization", () => ({
  listActiveOrganizations: vi.fn(async () => orgs),
  setSuperAdminOrg: (id: string | null) => setSuperAdminOrg(id),
  // Completar el mock (antes faltaba y el hook registraba un aviso de ruido).
  getSuperAdminOrg: () => getSuperAdminOrg(),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <OrganizationProvider>{children}</OrganizationProvider>
  </QueryClientProvider>
);

describe("OrganizationContext · super admin sin organización", () => {
  beforeEach(() => {
    setAuthSnapshot({ userId: "sa-1", email: null, organizationId: null, organizationName: null, role: "super_admin", effectiveRole: "super_admin" });
    getSuperAdminOrg.mockReset();
    getSuperAdminOrg.mockResolvedValue(null);
    setSuperAdminOrg.mockClear();
  });

  it("35: cambio efectivo invalida descarga y reporte antes del roundtrip al servidor", async () => {
    getSuperAdminOrg.mockResolvedValue("org-a");
    const { result } = renderHook(() => useOrganization(), { wrapper });
    await waitFor(() => expect(result.current.organizationId).toBe("org-a"));
    const scope = captureAuthOperationScope(); const report = buildErrorReport({ error: new Error("descarga NC original") });
    act(() => {
      result.current.setActiveOrganization("org-b");
      expect(scope.isCurrent()).toBe(false);
      expect(isCurrentErrorReport(report)).toBe(false);
    });
    await waitFor(() => expect(result.current.organizationId).toBe("org-b"));
    const next = captureAuthOperationScope();
    await act(async () => { await result.current.setActiveOrganization("org-b"); });
    expect(next.isCurrent()).toBe(true);
  });

  it("clears short-lived data again after the server finishes switching tenant", async () => {
    const { result } = renderHook(() => useOrganization(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let finish!: () => void;
    setSuperAdminOrg.mockImplementationOnce(() => new Promise<undefined>((resolve) => { finish = () => resolve(undefined); }));
    const reset = vi.fn(); const unregister = registerSessionCache(reset);
    try {
      act(() => { void result.current.setActiveOrganization("org-b"); });
      expect(reset).toHaveBeenCalled();
      reset.mockClear();
      await act(async () => { finish(); });
      expect(reset).toHaveBeenCalledOnce();
    } finally { unregister(); }
  });

  it("no auto-selecciona ninguna organización", async () => {
    const { result } = renderHook(() => useOrganization(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.organizationId).toBeNull();
    expect(result.current.requiereSeleccionOrg).toBe(true);
    expect(result.current.organizations).toHaveLength(2);
  });

  it("hidrata el tenant que ya confirmó el servidor", async () => {
    getSuperAdminOrg.mockResolvedValue("org-b");
    const { result } = renderHook(() => useOrganization(), { wrapper });
    // Timeout holgado: bajo la suite completa el efecto de hidratación tarda
    // más que el default de 1s de `waitFor` (test intermitente en CI).
    await waitFor(() => expect(result.current.organizationId).toBe("org-b"), { timeout: 15000 });
    expect(result.current.requiereSeleccionOrg).toBe(false);
  });

  it("salir del tenant confirma la selección vacía en el servidor", async () => {
    getSuperAdminOrg.mockResolvedValue("org-a");
    const { result } = renderHook(() => useOrganization(), { wrapper });
    await waitFor(() => expect(result.current.organizationId).toBe("org-a"));
    await act(async () => { await result.current.clearActiveOrganization(); });
    await waitFor(() => expect(result.current.organizationId).toBeNull());
    await waitFor(() => expect(setSuperAdminOrg).toHaveBeenCalledWith(null));
  });

  // Sin esta sincronización las RPC de agregación (`dashboard_summary`, ...)
  // resolvían la organización en el servidor con `org_scope()` y el super admin
  // veía los datos de otro tenant que quedó fijado antes.
  it("persiste el tenant elegido en el servidor", async () => {
    const { result } = renderHook(() => useOrganization(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.setActiveOrganization("org-b"); });
    await waitFor(() => expect(setSuperAdminOrg).toHaveBeenCalledWith("org-b"));
  });

  it("restaurar una selección confirmada no genera escrituras", async () => {
    getSuperAdminOrg.mockResolvedValue("org-a");
    const { result } = renderHook(() => useOrganization(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(setSuperAdminOrg).not.toHaveBeenCalled();
    expect(result.current.organizationId).toBe("org-a");
  });
});
