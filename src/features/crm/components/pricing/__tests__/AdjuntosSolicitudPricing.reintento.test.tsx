import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { AdjuntosSolicitudPricing } from "../AdjuntosSolicitudPricing";

const { listar, subir, url } = vi.hoisted(() => ({ listar: vi.fn(), subir: vi.fn(), url: vi.fn() }));
vi.mock("@/features/crm/services/pricing/adjuntosPricing", () => ({
  listarAdjuntos: listar, subirAdjunto: subir, urlAdjunto: url,
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

beforeEach(() => {
  listar.mockReset().mockResolvedValue([]);
  subir.mockReset().mockResolvedValue(undefined);
  url.mockReset();
});

function abrir() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const vista = (org: string, solicitud: string) => <QueryClientProvider client={client}>
    <AdjuntosSolicitudPricing organizationId={org} solicitudId={solicitud} puedeAdjuntar />
  </QueryClientProvider>;
  const { container, rerender } = render(vista("org", "guardada"));
  const files = ["A.pdf", "B.pdf", "C.pdf"].map((nombre) => new File(["%PDF-1.7"], nombre));
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files } });
  return (org: string, solicitud: string) => rerender(vista(org, solicitud));
}

it("RC-005 reintenta B y C sin repetir A en una solicitud existente", async () => {
  subir.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("B falló"));
  abrir();
  const reintentar = await screen.findByRole("button", { name: "Reintentar pendientes" });
  expect(screen.queryByText("A.pdf")).not.toBeInTheDocument();
  expect(screen.getByText("B.pdf")).toBeVisible();
  expect(screen.getByText("C.pdf")).toBeVisible();
  await waitFor(() => expect(reintentar).toBeEnabled());
  fireEvent.click(reintentar);
  fireEvent.click(reintentar);
  await waitFor(() => expect(subir).toHaveBeenCalledTimes(4));
  expect(subir.mock.calls.map(([, , f]) => f.name)).toEqual(["A.pdf", "B.pdf", "B.pdf", "C.pdf"]);
  expect(subir.mock.calls.every(([org, id]) => org === "org" && id === "guardada")).toBe(true);
  await waitFor(() => expect(screen.queryByText("C.pdf")).not.toBeInTheDocument());
});

it("RC-005 permite quitar el archivo rechazado y conserva el resto en su solicitud", async () => {
  subir.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("B falló"));
  const cambiar = abrir();
  fireEvent.click(await screen.findByRole("button", { name: "Quitar B.pdf" }));
  expect(screen.queryByText("B.pdf")).not.toBeInTheDocument();
  expect(screen.getByText("C.pdf")).toBeVisible();
  cambiar("org", "otra");
  expect(screen.queryByText("C.pdf")).not.toBeInTheDocument();
  expect(screen.queryByText("Reintentar pendientes")).not.toBeInTheDocument();
  expect(subir).toHaveBeenCalledTimes(2);
});

it("RC-005 corta un lote en vuelo si se cambia de organización", async () => {
  let liberar!: () => void;
  subir.mockImplementationOnce(() => new Promise<void>((resolve) => { liberar = resolve; }));
  const cambiar = abrir();
  await waitFor(() => expect(subir).toHaveBeenCalledOnce());
  cambiar("otra", "otra");
  liberar();
  await screen.findByText("Sin archivos adjuntos.");
  expect(subir).toHaveBeenCalledOnce();
});

it("muestra botón type=button para reintentar enlace cuando falla urlAdjunto", async () => {
  listar.mockResolvedValueOnce([
    { path: "org/guardada/doc.pdf", nombre: "doc.pdf", tamano: 2048, esImagen: false },
  ]);
  url.mockRejectedValueOnce(new Error("enlace falló")).mockResolvedValueOnce("https://example.test/doc.pdf");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdjuntosSolicitudPricing organizationId="org" solicitudId="guardada" puedeAdjuntar={false} />
    </QueryClientProvider>,
  );
  const btn = await screen.findByRole("button", { name: "Reintentar enlace de doc.pdf" });
  expect(btn).toHaveAttribute("type", "button");
  fireEvent.click(btn);
  const link = await screen.findByRole("link", { name: "doc.pdf" });
  expect(link).toHaveAttribute("href", "https://example.test/doc.pdf");
  expect(url).toHaveBeenCalledTimes(2);
});
