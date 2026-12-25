import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TabCatalogosGlobales from "../TabCatalogosGlobales";

vi.mock("@/features/configuracion", () => ({
  TabPuertos: () => <div>Panel Puertos</div>,
  TabNavieras: () => <div>Panel Navieras</div>,
  TabTiposContenedor: () => <div>Panel Contenedores</div>,
  TabTipoCambioDof: () => <div>Panel TC DOF</div>,
}));

function activateTab(tab: HTMLElement) {
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
}

describe("TabCatalogosGlobales", () => {
  it("muestra puertos por defecto y permite cambiar entre catálogos", () => {
    render(<TabCatalogosGlobales />);

    expect(screen.getByText("Panel Puertos")).toBeVisible();
    activateTab(screen.getByRole("tab", { name: /Navieras/i }));
    expect(screen.getByText("Panel Navieras")).toBeVisible();
    activateTab(screen.getByRole("tab", { name: /Tipos de Contenedor/i }));
    expect(screen.getByText("Panel Contenedores")).toBeVisible();
    activateTab(screen.getByRole("tab", { name: /Tipo de Cambio DOF/i }));
    expect(screen.getByText("Panel TC DOF")).toBeVisible();
  });
});
