import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NotificacionesPopover } from "../NotificacionesPopover";

const { useNotificacionesInternas } = vi.hoisted(() => ({ useNotificacionesInternas: vi.fn() }));
vi.mock("@/features/notificaciones/hooks/useNotificacionesInternas", () => ({ useNotificacionesInternas }));

describe("NotificacionesPopover", () => {
  it("permite recorrer pendientes y termina de leer el texto antes de retirarlo", () => {
    const marcarLeida = vi.fn();
    const setPagina = vi.fn();
    const mostrar = (pagina: number) => {
      useNotificacionesInternas.mockReturnValue({
        notificaciones: [{ id: "aviso", titulo: "Aviso de prueba", mensaje: "Detalle", leida: false,
          enlace: null, created_at: "2026-12-04T06:00:00Z" }],
        pagina, setPagina, marcarLeida, noLeidas: 51, isSuccess: true,
      });
      return <MemoryRouter><TooltipProvider><NotificacionesPopover /></TooltipProvider></MemoryRouter>;
    };
    const { rerender } = render(mostrar(-1));
    const pulsar = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    pulsar("Notificaciones, 51 sin leer");
    pulsar("Ver pendientes");
    rerender(mostrar(0));
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    pulsar("Siguiente");
    rerender(mostrar(1));
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeDisabled();
    fireEvent.click(screen.getByText("Aviso de prueba"));
    expect(marcarLeida).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Aviso de prueba"));
    expect(marcarLeida).toHaveBeenCalledWith("aviso");
    pulsar("Anterior");
    rerender(mostrar(0));
    pulsar("Ver recientes");
    expect(setPagina.mock.calls).toEqual([[0], [1], [0], [-1]]);
  });

  it("nombra el panel y no coloca el foco inicial en el marcado masivo", async () => {
    const marcarTodasLeidas = vi.fn();
    useNotificacionesInternas.mockReturnValue({
      notificaciones: [], noLeidas: 1, isSuccess: true, isError: false, marcarTodasLeidas,
    });
    render(
      <MemoryRouter>
        <TooltipProvider><NotificacionesPopover /></TooltipProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Notificaciones, 1 sin leer" }));
    const panel = screen.getByRole("dialog", { name: "Notificaciones" });
    const marcar = screen.getByRole("button", { name: "Marcar todas como leídas" });
    await waitFor(() => expect(panel).toContainElement(document.activeElement as HTMLElement));
    expect(marcar).not.toHaveFocus();
    expect(marcarTodasLeidas).not.toHaveBeenCalled();
  });

  it("distingue entre carga, error y una bandeja vacía confirmada", () => {
    const refetch = vi.fn();
    const base = { notificaciones: [], noLeidas: 0, refetch };
    useNotificacionesInternas.mockReturnValue({ ...base, isFetching: true, isSuccess: false, isError: false });
    const ui = () => (
      <MemoryRouter>
        <TooltipProvider><NotificacionesPopover /></TooltipProvider>
      </MemoryRouter>
    );
    const { rerender } = render(ui());
    fireEvent.click(screen.getByRole("button", { name: "Notificaciones" }));
    expect(screen.getByRole("status")).toHaveTextContent("Cargando notificaciones");
    expect(screen.queryByText("Sin notificaciones")).toBeNull();

    useNotificacionesInternas.mockReturnValue({ ...base, isFetching: false, isSuccess: false, isError: true });
    rerender(ui());
    expect(screen.getByRole("alert")).toHaveTextContent("No pudimos cargar las notificaciones");
    expect(screen.queryByText("Sin notificaciones")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();

    useNotificacionesInternas.mockReturnValue({ ...base, isFetching: false, isSuccess: true, isError: false });
    rerender(ui());
    expect(screen.getByText("Sin notificaciones")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("formatea avisos de Handover sin cadenas crudas de Cliente FK ni recorte inferior", () => {
    useNotificacionesInternas.mockReturnValue({
      notificaciones: [
        {
          id: "n-1",
          titulo: "Nuevo Handover COT-001",
          mensaje: "Cliente: ACME | Cliente FK: No | Terrestre N/A | Laredo → Monterrey | EXW | Contenedor: N/A x1 | Peso: 0 kg | Vol: 0 m3 | Seguro: No",
          leida: false,
          enlace: "/cotizaciones/1",
          created_at: "2026-12-04T06:00:00Z",
        },
      ],
      noLeidas: 1,
      isSuccess: true,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
      marcarLeida: vi.fn(),
      marcarTodasLeidas: vi.fn(),
      marcandoTodasLeidas: false,
    });
    render(
      <MemoryRouter>
        <TooltipProvider><NotificacionesPopover /></TooltipProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Notificaciones, 1 sin leer" }));
    expect(screen.getByText("ACME (prospecto) · Terrestre · Laredo → Monterrey · EXW")).toBeVisible();
    expect(screen.queryByText(/Cliente FK/i)).toBeNull();
  });

  it("suprime el tooltip Hint mientras el popover está abierto", async () => {
    useNotificacionesInternas.mockReturnValue({
      notificaciones: [], noLeidas: 0, isSuccess: true, isError: false, isFetching: false,
      refetch: vi.fn(), marcarLeida: vi.fn(), marcarTodasLeidas: vi.fn(), marcandoTodasLeidas: false,
    });
    render(
      <MemoryRouter>
        <TooltipProvider delayDuration={0}><NotificacionesPopover /></TooltipProvider>
      </MemoryRouter>,
    );
    const trigger = screen.getByRole("button", { name: "Notificaciones" });
    fireEvent.focus(trigger);
    await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("Notificaciones"));
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Notificaciones" })).toBeVisible();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
