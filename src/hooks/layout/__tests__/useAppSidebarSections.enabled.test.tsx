import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  actividades: vi.fn(() => ({ data: 0 })),
  porAprobar: vi.fn(() => ({ data: 0 })),
  porPagar: vi.fn(() => ({ data: 0 })),
  buzon: vi.fn(() => ({ data: 0 })),
  useAuth: vi.fn(),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: mocks.useAuth }));
vi.mock("@/features/auditoria/hooks", () => ({ useAuditoriaCount: () => ({ data: 0 }) }));
vi.mock("@/features/admin/hooks", () => ({ useAlertasPendingCount: () => ({ count: 0 }) }));
vi.mock("@/features/crm/hooks/useCrmDashboard", () => ({
  useActividadesVencidasCount: mocks.actividades,
}));
vi.mock("../useSidebarAlerts", () => ({
  useSidebarAlerts: () => ({
    totalAlertas: 0, embarquesDemora: 0, facturasVencidas: 0, garantiasAtoradas: 0, adminPendientes: 0,
  }),
}));
vi.mock("@/features/cxp/hooks", () => ({
  useCxpPendientesAprobacion: mocks.porAprobar,
  useCxpPorPagarCount: mocks.porPagar,
  useEntrantesPorCapturarCount: mocks.buzon,
}));

import { useAppSidebarSections } from "../useAppSidebarSections";

beforeEach(() => vi.clearAllMocks());

describe("RBAC-M7 useAppSidebarSections gating", () => {
  it("desactiva badges de CRM y CxP para un rol sin acceso (viewer)", () => {
    mocks.useAuth.mockReturnValue({ role: "viewer", effectiveRole: "viewer" });
    renderHook(() => useAppSidebarSections());
    expect(mocks.actividades).toHaveBeenCalledWith({ enabled: false });
    expect(mocks.porAprobar).toHaveBeenCalledWith({ enabled: false });
    expect(mocks.porPagar).toHaveBeenCalledWith({ enabled: false });
    expect(mocks.buzon).toHaveBeenCalledWith({ enabled: false });
  });

  it("activa badges de CRM y CxP para admin_org", () => {
    mocks.useAuth.mockReturnValue({ role: "admin_org", effectiveRole: "admin_org" });
    renderHook(() => useAppSidebarSections());
    expect(mocks.actividades).toHaveBeenCalledWith({ enabled: true });
    expect(mocks.porAprobar).toHaveBeenCalledWith({ enabled: true });
    expect(mocks.porPagar).toHaveBeenCalledWith({ enabled: true });
    expect(mocks.buzon).toHaveBeenCalledWith({ enabled: true });
  });
});
