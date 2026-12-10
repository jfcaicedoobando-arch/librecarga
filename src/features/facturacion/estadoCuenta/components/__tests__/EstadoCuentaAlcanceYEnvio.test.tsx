import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatDate } from "@/lib/formatters";
import { EstadoCuentaHeaderCard } from "../EstadoCuentaHeaderCard";
import { ExportActions } from "../ExportActions";
import type { FacturaEstadoCuenta } from "../../services/estadoCuenta";

vi.mock("@/lib/date/today", () => ({ todayLocalISO: () => "2026-12-09" }));
vi.mock("../../hooks/useExportActions", () => ({ useExportActions: () => ({ busy: null, soloUnCliente: true }) }));
vi.mock("@/features/cobranza", () => ({ DialogEnviarEstadoCuenta: () => null }));

describe("estado de cuenta por cliente", () => {
  it("identifica el periodo de emisión por separado del saldo vigente, incluso con un extremo abierto", () => {
    const vista = render(<EstadoCuentaHeaderCard desde="2026-11-01" hasta="2026-11-30" />);
    expect(screen.getByText("Periodo de emisión").parentElement).toHaveTextContent(formatDate("2026-11-30"));
    expect(screen.getByText("Saldo vigente al").parentElement).toHaveTextContent(formatDate("2026-12-09"));
    vista.rerender(<EstadoCuentaHeaderCard hasta="2026-11-30" />);
    expect(screen.getByText("Periodo de emisión").parentElement).toHaveTextContent(`Hasta ${formatDate("2026-11-30")}`);
    expect(screen.getByText("Saldo vigente al").parentElement).toHaveTextContent(formatDate("2026-12-09"));
  });

  it("permite descargar sin permiso de envío y muestra correo sólo a cobranza habilitada", () => {
    const datos = { clienteIds: ["cliente"], rows: [{ cliente_nombre: "Empresa" } as FacturaEstadoCuenta] };
    const vista = render(<ExportActions {...datos} puedeEnviarCorreo={false} />);
    expect(screen.getByRole("button", { name: "CSV" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "PDF" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Enviar" })).toBeNull();
    vista.rerender(<ExportActions {...datos} puedeEnviarCorreo />);
    expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled();
  });
});
