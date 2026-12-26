import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dlgMock = vi.hoisted(() => ({ forceNullClose: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return {
    ...actual,
    useFormDialogCerrar: () => {
      const real = actual.useFormDialogCerrar();
      return dlgMock.forceNullClose ? null : real;
    },
  };
});

vi.mock("@/features/admin/hooks", () => ({
  useCreateOrgMember: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/features/admin/hooks/useBrokers", () => ({
  useCrearBroker: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/features/admin/hooks/useNuevaOrganizacionUsuarios", () => ({
  useNuevaOrganizacionUsuarios: () => ({
    data: [], isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  }),
}));

import CrearMiembroOrgDialog from "../CrearMiembroOrgDialog";
import { NuevaOrganizacionDialog } from "../NuevaOrganizacionDialog";
import NuevoBrokerDialog from "../brokers/NuevoBrokerDialog";
import { DiagnosticoFilters } from "../DiagnosticoFilters";
import HealthSlowestTable from "../diagnosticoHealth/HealthSlowestTable";

beforeEach(() => {
  dlgMock.forceNullClose = false;
});

describe("Ronda 7 — Admin cobertura UI", () => {
  it("CrearMiembroOrgDialog ejecuta onCancelar cuando no hay contexto de cierre", () => {
    dlgMock.forceNullClose = true;
    const onOpenChange = vi.fn();
    render(
      <CrearMiembroOrgDialog open onOpenChange={onOpenChange} organizationId="org-1" onCreated={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("NuevaOrganizacionDialog ejecuta onCancelar cuando no hay contexto de cierre", () => {
    dlgMock.forceNullClose = true;
    const onOpenChange = vi.fn();
    render(
      <NuevaOrganizacionDialog
        open
        onOpenChange={onOpenChange}
        nombre=""
        onNombreChange={vi.fn()}
        rfc=""
        onRfcChange={vi.fn()}
        ownerUserId=""
        onOwnerUserIdChange={vi.fn()}
        onCreate={vi.fn()}
        isPending={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("NuevoBrokerDialog ejecuta onCancelar cuando no hay contexto de cierre", () => {
    dlgMock.forceNullClose = true;
    const onOpenChange = vi.fn();
    render(<NuevoBrokerDialog open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("DiagnosticoFilters marca aria-invalid en ambos DatePickerMx al capturar fechas inválidas", () => {
    render(
      <DiagnosticoFilters
        level="todos"
        onLevelChange={vi.fn()}
        fn="todos"
        onFnChange={vi.fn()}
        fnOptions={["fn_a"]}
        search=""
        onSearchChange={vi.fn()}
        from={null}
        to={null}
        onFromChange={vi.fn()}
        onToChange={vi.fn()}
        onReset={vi.fn()}
      />,
    );
    const desde = screen.getByLabelText("Desde");
    const hasta = screen.getByLabelText("Hasta");
    fireEvent.change(desde, { target: { value: "99/99/2026" } });
    fireEvent.blur(desde);
    fireEvent.change(hasta, { target: { value: "99/99/2026" } });
    fireEvent.blur(hasta);
    expect(desde).toHaveAttribute("aria-invalid", "true");
    expect(hasta).toHaveAttribute("aria-invalid", "true");
  });

  it("HealthSlowestTable formatea latencias en segundos, milisegundos y vacío", () => {
    render(
      <HealthSlowestTable
        loading={false}
        data={[
          { fn: "rpc_lenta", p50_ms: 1500, p95_ms: 250, total: 12 },
          { fn: "rpc_nula", p50_ms: null, p95_ms: null, total: 1 },
        ]}
      />,
    );
    expect(screen.getByText("1.50 s")).toBeVisible();
    expect(screen.getByText("250 ms")).toBeVisible();
    expect(screen.getAllByText("—")).toHaveLength(2);
  });
});
