// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import TrackingPublico from "@/features/embarques/routes/TrackingPublico";
import PortalProforma from "@/features/proformas/routes/PortalProforma";

const trackingState = vi.hoisted(() => ({
  value: { data: undefined, isLoading: true, isFetching: false, error: null as Error | null, refetch: vi.fn() },
}));
vi.mock("@/features/embarques/hooks/useTrackingPublicoPage", () => ({
  useTrackingPublicoPage: () => trackingState.value,
}));
vi.mock("@/features/proformas/hooks/usePortalProforma", () => ({
  usePortalProforma: () => ({
    loading: false,
    error: null,
    data: { estado_link: "token_invalido", proforma: null, conceptos: [] },
    submitting: false,
    responder: vi.fn(),
    recargar: vi.fn(),
  }),
}));

describe("TrackingPublico y PortalProforma — landmarks, h1 y SEO", () => {
  it("TrackingPublico expone main, h1 visible y title en estado de carga", () => {
    trackingState.value = { data: undefined, isLoading: true, isFetching: false, error: null, refetch: vi.fn() };
    render(
      <MemoryRouter initialEntries={["/tracking/abc"]}>
        <Routes><Route path="/tracking/:token" element={<TrackingPublico />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Seguimiento de embarque" })).toBeVisible();
    expect(document.title).toBe("Seguimiento de embarque · Libre Carga");
  });

  it("TrackingPublico expone main, h1 visible y title en estado de error", () => {
    trackingState.value = { data: undefined, isLoading: false, isFetching: false, error: new Error("invalid_token"), refetch: vi.fn() };
    render(
      <MemoryRouter initialEntries={["/tracking/abc"]}>
        <Routes><Route path="/tracking/:token" element={<TrackingPublico />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Seguimiento de embarque" })).toBeVisible();
    expect(document.title).toBe("Seguimiento de embarque · Libre Carga");
  });

  it("TrackingPublico permite reintentar cuando el error es transitorio y hay token", () => {
    const refetch = vi.fn();
    trackingState.value = { data: undefined, isLoading: false, isFetching: false, error: new Error("network"), refetch };
    render(
      <MemoryRouter initialEntries={["/tracking/abc"]}>
        <Routes><Route path="/tracking/:token" element={<TrackingPublico />} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /reintentar seguimiento/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("PortalProforma expone landmark main y h1 visible", () => {
    render(
      <MemoryRouter initialEntries={["/portal/proformas/bad"]}>
        <Routes><Route path="/portal/proformas/:token" element={<PortalProforma />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Portal de proformas" })).toBeVisible();
  });
});
