import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteDetalleTabs } from "../ClienteDetalleTabs";

const perms = vi.hoisted(() => ({
  canEditExpediente: false,
  canEnviarEstadoCuenta: false,
  canVerPortalCliente: false,
  canInvitarPortalCliente: false,
  canRevocarPortalCliente: false,
  canEditarContactosCliente: false,
}));

vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => perms }));
vi.mock("@/features/cliente/components/TabPortalCliente", () => ({
  default: ({ canInvite, canRevoke }: { canInvite?: boolean; canRevoke?: boolean }) => (
    <div>Portal:invite={String(canInvite)}:revoke={String(canRevoke)}</div>
  ),
}));
vi.mock("@/features/cliente/components/TablaContactos", () => ({
  default: ({ canEdit }: { canEdit: boolean }) => <div>Contactos:edit={String(canEdit)}</div>,
}));
vi.mock("@/features/crm", () => ({ Cliente360Panel: () => null }));
vi.mock("@/features/facturacion", () => ({ EstadoCuentaModule: () => null }));
vi.mock("@/features/cliente/components/ClienteDocumentosTab", () => ({ ClienteDocumentosTab: () => null }));
vi.mock("@/features/cliente/components/detalle/ClienteInformacionCard", () => ({ ClienteInformacionCard: () => null }));
vi.mock("@/features/cliente/components/detalle/ClienteCreditoCard", () => ({ ClienteCreditoCard: () => null }));
vi.mock("../ClienteDetalleTablasTabs", () => ({ ClienteDetalleTablasTabs: () => null }));

const props = {
  cliente: {
    id: "c1", organization_id: "org-1", direccion: "", ciudad: "", estado: "",
    cp: "", contacto: "", email: "", telefono: "",
  },
  consultaContactos: { contactos: [], isLoading: false, error: null, onRetry: vi.fn(), isFetching: false },
  canEdit: true,
  embarquesCliente: [], loadingEmbarques: false, errorEmbarques: null, refetchEmbarques: vi.fn(), fetchingEmbarques: false,
  cotizacionesCliente: [], loadingCotizaciones: false, errorCotizaciones: null, refetchCotizaciones: vi.fn(), fetchingCotizaciones: false,
  openNewContact: vi.fn(), openEditContact: vi.fn(), startDelete: vi.fn(),
};

beforeEach(() => {
  Object.assign(perms, {
    canVerPortalCliente: false,
    canInvitarPortalCliente: false,
    canRevocarPortalCliente: false,
    canEditarContactosCliente: false,
  });
});

describe("RBAC-H3 ClienteDetalleTabs", () => {
  it("oculta la pestaña Portal y bloquea contactos cuando no hay permisos específicos", () => {
    render(<MemoryRouter><ClienteDetalleTabs {...props} /></MemoryRouter>);
    expect(screen.queryByRole("tab", { name: "Portal" })).not.toBeInTheDocument();
    expect(screen.getByText("Contactos:edit=false")).toBeVisible();
  });

  it("muestra la pestaña Portal y pasa permisos independientes cuando existen", () => {
    perms.canVerPortalCliente = true;
    perms.canRevocarPortalCliente = true;
    perms.canEditarContactosCliente = true;
    const portal = render(
      <MemoryRouter initialEntries={["/?tab=portal"]}><ClienteDetalleTabs {...props} /></MemoryRouter>,
    );
    expect(screen.getByRole("tab", { name: "Portal" })).toBeVisible();
    expect(screen.getByText("Portal:invite=false:revoke=true")).toBeVisible();
    portal.unmount();

    render(<MemoryRouter><ClienteDetalleTabs {...props} /></MemoryRouter>);
    expect(screen.getByText("Contactos:edit=true")).toBeVisible();
  });
});
