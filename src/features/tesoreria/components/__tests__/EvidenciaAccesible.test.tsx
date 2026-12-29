import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { formatDate } from "@/lib/formatters";
import { propuestas, type Bandeja, type Linea } from "../../domain/evidencia";
import { RevisarEvidencia } from "../RevisarEvidencia";
import { TablaEvidencia } from "../TablaEvidencia";

const movil = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: movil }));
vi.mock("@/hooks/shared/useAutorEvento", () => ({ useAutorEvento: () => "Tesorería" }));
vi.mock("../../hooks/useRevisionMes", () => ({
  useApuntesHistorialBancario: () => ({
    data: [{ id: "m", concepto: "Transferencia SPEI", estado_conciliacion: "Conciliado", pago_proveedor_id: "p" }],
  }),
}));

const fecha = "2026-11-18";
const referencia = "20261118ABCD00004982176095213";
const linea: Linea = {
  id: "l", fecha, referencia, concepto: "Transferencia SPEI", importe: -100, saldo: null,
  archivo: "estado.pdf", ocurrencia: 1, revision: null, vinculos: [],
};
const datos: Bandeja = {
  moneda: "MXN", cierre: null,
  filas: [linea, { ...linea, id: "otra", ocurrencia: 2 }, { ...linea, id: "sin", referencia: "" }],
  movimientos: [],
};

it.each([false, true])("identifica el detalle de cada línea, incluso sin referencia o repetida (móvil %s)", (mobile) => {
  movil.mockReturnValue(mobile);
  const elegir = vi.fn();
  render(<TablaEvidencia filas={propuestas(datos)} moneda="MXN" marcados={[]} marcar={vi.fn()}
    setSeleccion={elegir} detalleId="detalle" seleccion="otra" />);
  const nombre = `Detalle del ${formatDate(fecha)} · `;
  expect(screen.getByRole("button", { name: nombre + referencia })).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("button", { name: nombre + linea.concepto })).toBeVisible();
  const boton = screen.getByRole("button", { name: nombre + referencia + " · ocurrencia 2" });
  expect(boton).toHaveAttribute("aria-controls", "detalle");
  fireEvent.click(boton);
  expect(elegir).toHaveBeenCalledWith("otra");
  if (!mobile) {
    expect(screen.getByRole("table")).not.toHaveClass("min-w-max");
    expect(screen.getAllByText(referencia)[0]).toHaveClass("block");
    expect(screen.getByRole("columnheader", { name: "Revisar" })).toBeVisible();
  }
});

it.each(["Transferencia SPEI", "Abono local"])("preserva el pago y evita repetir el concepto al revisar %s", (concepto) => {
  const vinculo = { id: "v", movimiento: "m", importe: 100, motivo: "Verificado" };
  const activa = { ...linea, concepto, vinculos: [vinculo], historial: [{
    ...vinculo, fecha, referencia, autor: "u", creado: fecha, reverso: null, cobros: [],
  }] };
  render(<QueryClientProvider client={new QueryClient()}>
    <RevisarEvidencia cuenta="cta" datos={datos} linea={activa} ocupado={false} enviar={vi.fn()} />
  </QueryClientProvider>);
  expect(screen.getByText(`Banco · ${concepto}`)).toBeVisible();
  expect(screen.getByRole("button", { name: "Ver pago" })).toBeEnabled();
  expect(screen.getByText(/Aplicado MXN 100.00 · Pendiente MXN 0.00/)).toBeVisible();
  expect(screen.queryByText("Auxiliar · Transferencia SPEI") !== null).toBe(concepto !== linea.concepto);
  expect(screen.getAllByText(/Transferencia SPEI/).filter(el => !el.closest("details"))).toHaveLength(1);
  fireEvent.click(screen.getByText("Historial del vínculo"));
  expect(screen.getByText("Verificado")).toBeVisible();
});

it("distingue abonos idénticos y protege sólo los cambios que todavía existen", () => {
  const editar = vi.fn(), enviar = vi.fn();
  const activa = { ...linea, importe: 100 };
  const movimientos = ["aaaaaaaa-1", "bbbbbbbb-2"].map(id => ({
    id, fecha, referencia: " ", concepto: "Depósito", importe: 100, aplicado: 0, version: "1",
    capturadoEn: "2026-11-18T20:16:33Z",
  }));
  render(<QueryClientProvider client={new QueryClient()}>
    <RevisarEvidencia cuenta="cta" datos={{ ...datos, movimientos, filas: [activa] }}
      linea={activa} ocupado={false} enviar={enviar} editar={editar} />
  </QueryClientProvider>);
  expect(screen.getAllByText(/sin referencia bancaria|no tiene referencia bancaria/i)).toHaveLength(2);
  expect(screen.queryByText(/Referencia distinta/)).toBeNull();
  expect(screen.getAllByText(/14:16:33/)).toHaveLength(2);
  const primero = screen.getByRole("spinbutton", { name: /Apunte aaaaaaaa/ });
  const segundo = screen.getByRole("spinbutton", { name: /Apunte bbbbbbbb/ });
  expect(primero).toHaveValue(null);
  fireEvent.click(screen.getByRole("button", { name: /Aplicar .*Apunte bbbbbbbb/ }));
  expect(segundo).toHaveValue(100);
  expect(editar).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole("button", { name: /Quitar .*Apunte bbbbbbbb/ }));
  expect(editar).toHaveBeenLastCalledWith(false);
  const historica = screen.getByRole("checkbox", { name: /Operación histórica para cotejar/ });
  fireEvent.click(historica);
  expect(editar).toHaveBeenLastCalledWith(true);
  fireEvent.click(historica);
  expect(editar).toHaveBeenLastCalledWith(false);
  const nota = screen.getByRole("textbox");
  fireEvent.change(nota, { target: { value: "Pendiente" } });
  fireEvent.change(primero, { target: { value: "20" } });
  fireEvent.change(primero, { target: { value: "" } });
  expect(editar).toHaveBeenLastCalledWith(true);
  fireEvent.change(nota, { target: { value: "" } });
  expect(editar).toHaveBeenLastCalledWith(false);
  expect(enviar).not.toHaveBeenCalled();
});
