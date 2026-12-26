import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";

const state = vi.hoisted(() => ({
  mobile: false,
  restore: vi.fn(),
  clipboardWrite: vi.fn(),
}));

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isAdmin: true }),
  useDocumentTitle: vi.fn(),
  useIsMobile: () => state.mobile,
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "self" } }) }));
vi.mock("@/features/admin/hooks", () => ({
  useAdminOrganizacionesController: () => ({
    state: { search: "", planFilter: "todos", estadoFilter: "todos", dialogOpen: false, nombre: "", rfc: "", ownerUserId: "" },
    setters: { setSearch: vi.fn(), setPlanFilter: vi.fn(), setEstadoFilter: vi.fn(), setDialogOpen: vi.fn(), setNombre: vi.fn(), setRfc: vi.fn(), setOwnerUserId: vi.fn() },
    data: {
      orgs: [{ id: "org-1", nombre: "acmecarga", rfc: "acm010101aa1", plan: "Pro", activo: true }],
      filtered: [{ id: "org-1", nombre: "acmecarga", rfc: "acm010101aa1", plan: "Pro", activo: true }],
      planes: ["Pro"], isLoading: false, isError: false, refetch: vi.fn(),
    },
    createOrg: { mutate: vi.fn(), isPending: false },
  }),
  useIdempotenciaLog: () => ({
    filtroFn: "todos", setFiltroFn: vi.fn(), page: 0, setPage: vi.fn(), hasNextPage: false,
    rows: [{ key: "12345678-aaaa-bbbb-9999", fn: "crear_embarque_completo", created_at: "2026-12-01T10:00:00Z", user_email: "a@b.mx", user_id: "u1", hits: 0, pending: false }],
    isLoading: false, isFetching: false, isError: false, refetch: vi.fn(),
    totales: { totalCreados: 1, totalCacheados: 0, totalDuplicadosBloqueados: 0 },
  }),
  usePapelera: () => ({
    tabla: "embarques", setTabla: vi.fn(), page: 0, setPage: vi.fn(), pageSize: 50, hasNextPage: false,
    rows: [{ id: "tr-1", label: "EMB-001", deleted_at: "2026-12-01T10:00:00Z", deleted_by_email: "a@b.mx", deleted_by: "u1" }],
    isLoading: false, isError: false, refetch: vi.fn(),
    counts: [{ tabla: "embarques", total: 1 }],
    restore: { mutate: state.restore, isPending: false },
    purge: { mutateAsync: vi.fn(), isPending: false },
    countsLoading: false, countsError: false, countsFetching: false, refetchCounts: vi.fn(),
  }),
}));
vi.mock("@/features/admin/hooks/usuario", () => ({
  useUsuarios: () => ({
    data: [{ user_id: "u-2", email: "user@b.mx", role: "operativo", estado: "activo", organizacion_nombre: "Acme", created_at: "2026-12-01T00:00:00Z" }],
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  }),
  useUsuariosOrgScope: () => "org-1",
  useUpdateUserRole: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteUser: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useQuitarDeOrganizacion: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useResetPasswordUsuario: () => ({ mutate: vi.fn(), isPending: false }),
  useCambiarAccesoUsuario: () => ({ mutate: vi.fn(), isPending: false }),
  useUsuariosPortalCliente: () => ({
    data: [{ id: "pc-1", user_id: "u-pc", email: "cli@b.mx", cliente_nombre: "Cliente SA", created_at: "2026-12-01T00:00:00Z" }],
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
  useUsuariosPortalAgente: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useDeletePortalUser: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import AdminOrganizaciones from "../AdminOrganizaciones";
import Idempotencia from "../Idempotencia";
import Papelera from "../Papelera";
import { PortalUsuariosTab } from "../admin-org/PortalUsuariosTab";
import { UsuariosInternosTab } from "../admin-org/UsuariosInternosTab";

beforeEach(() => {
  vi.clearAllMocks();
  state.mobile = true;
  state.clipboardWrite.mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText: state.clipboardWrite } });
});

describe("Ronda 5 — Admin ResponsiveDataTable mobileCard y celdas", () => {
  it("renderiza mobileCard de AdminOrganizaciones", () => {
    render(<MemoryRouter><AdminOrganizaciones /></MemoryRouter>, { wrapper: createWrapper() });
    expect(screen.getByText("Acmecarga")).toBeVisible();
  });

  it("renderiza Idempotencia en escritorio (badge) y móvil (copiar requestId)", async () => {
    state.mobile = false;
    const { unmount } = render(<MemoryRouter><Idempotencia /></MemoryRouter>);
    expect(screen.getByText("Creado")).toBeVisible();
    unmount();
    state.mobile = true;
    render(<MemoryRouter><Idempotencia /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Copiar requestId completo" }));
    await waitFor(() => expect(state.clipboardWrite).toHaveBeenCalledWith("12345678-aaaa-bbbb-9999"));
  });

  it("renderiza mobileCard de Papelera y ejecuta Restaurar y Purgar", () => {
    render(<MemoryRouter><Papelera /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Restaurar" }));
    expect(state.restore).toHaveBeenCalledWith("tr-1");
    fireEvent.click(screen.getByRole("button", { name: "Purgar" }));
    expect(screen.getByRole("alertdialog")).toBeVisible();
  });

  it("renderiza mobileCard de PortalUsuariosTab y abre confirmación de eliminar", () => {
    render(<MemoryRouter><PortalUsuariosTab tipo="cliente" /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Eliminar usuario cli@b.mx" }));
    expect(screen.getByRole("alertdialog")).toBeVisible();
  });

  it("renderiza mobileCard de UsuariosInternosTab y cambia rol", async () => {
    render(<MemoryRouter><UsuariosInternosTab /></MemoryRouter>);
    expect(screen.getByText("user@b.mx")).toBeVisible();
    fireEvent.click(screen.getByRole("combobox", { name: "Rol de user@b.mx" }));
    fireEvent.click(await screen.findByRole("option", { name: /Administrador/i }));
    expect(await screen.findByRole("alertdialog")).toBeVisible();
  });
});
