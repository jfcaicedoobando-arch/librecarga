import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import FacturapiCredencialesCard from "../FacturapiCredencialesCard";

const mocks = vi.hoisted(() => ({ query: vi.fn(), refetch: vi.fn(), upsert: vi.fn(), canEmitirFactura: true }));
vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ organization: { id: "org-test" } }),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canEmitirFactura: mocks.canEmitirFactura }),
}));
vi.mock("@/hooks/shared", () => ({ useCopyText: () => vi.fn() }));
vi.mock("@/features/configuracion/hooks/useFacturapiCredenciales", () => ({
  useFacturapiCredenciales: mocks.query,
  useUpsertFacturapiCredenciales: () => ({ mutateAsync: mocks.upsert }),
}));
vi.mock("../FacturapiWebhookUrlSection", () => ({ FacturapiWebhookUrlSection: () => null }));
vi.mock("../FacturapiOnboardingWizard", () => ({ default: () => null }));
vi.mock("../FacturapiApiKeyRow", () => ({ FacturapiApiKeyRow: () => null }));

const datosGuardados = { ambiente: "sandbox", api_key_sandbox_last4: "TEST" };

beforeEach(() => {
  mocks.canEmitirFactura = true;
  mocks.query.mockClear();
  mocks.query.mockReturnValue({ data: datosGuardados, refetch: mocks.refetch });
  mocks.refetch.mockClear();
});

it("mantiene el ambiente confirmado en el encabezado al editar el borrador", () => {
  render(<FacturapiCredencialesCard />);
  fireEvent.click(screen.getByText("Modo avanzado — editar campos manualmente"));
  fireEvent.click(screen.getByRole("radio", { name: "Producción" }));
  expect(screen.getByRole("heading", { name: /FacturApi.*Configurado Sandbox/ })).toBeVisible();
  expect(screen.getByText(/Ambiente activo: Sandbox\. Cambiará a Producción al guardar\./).closest('[role="status"]')).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Activar Producción" })).toBeEnabled();
});

it("ofrece reintento y bloquea la edición mientras la lectura falle", () => {
  mocks.query.mockReturnValue({ data: datosGuardados, isError: true, refetch: mocks.refetch });
  render(<FacturapiCredencialesCard />);
  expect(screen.getByRole("alert")).toHaveTextContent("Última lectura disponible · Sandbox");
  expect(screen.queryByRole("button", { name: "Guardar configuración" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Reconfigurar" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(mocks.refetch).toHaveBeenCalledOnce();
});

it("evita mencionar 'Pega abajo tus API keys' cuando el modo avanzado está colapsado", () => {
  render(<FacturapiCredencialesCard />);
  expect(screen.queryByText(/Pega abajo tus API keys/i)).toBeNull();
  expect(screen.getByText(/asistente guiado o despliega el modo avanzado/i)).toBeVisible();
});

it("no renderiza ni consulta credenciales si el usuario no puede emitir facturas", () => {
  mocks.canEmitirFactura = false;
  const { container } = render(<FacturapiCredencialesCard />);
  expect(container).toBeEmptyDOMElement();
  expect(mocks.query).toHaveBeenCalledWith(null);
});

it("guarda con fecha válida y bloquea Guardar configuración si CSD vence es inválida", async () => {
  mocks.upsert.mockResolvedValueOnce(undefined);
  render(<FacturapiCredencialesCard />);
  fireEvent.click(screen.getByText("Modo avanzado — editar campos manualmente"));
  const btn = screen.getByRole("button", { name: "Guardar configuración" });
  fireEvent.click(btn);
  expect(mocks.upsert).toHaveBeenCalledOnce();
  const csd = screen.getByLabelText("CSD vence");
  fireEvent.change(csd, { target: { value: "99/99/2026" } });
  fireEvent.blur(csd);
  expect(csd).toHaveAttribute("aria-invalid", "true");
  expect(btn).toBeDisabled();
});
