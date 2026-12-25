// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { revokeAuthOperations } from "@/lib/auth/authOperationScope";
import { HistorialCotejoPdf } from "../HistorialCotejoPdf";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));
const id = crypto.randomUUID();
const autor = crypto.randomUUID();
const evaluacion = {
  estado: id, anterior: 1, soporte: "sha256:" + "0".repeat(64), firma: "1".repeat(64),
  lectura: "2".repeat(64), inicial: "3".repeat(64), cambio: false, resultado: "coincidencia",
  modeloReportado: true, texto: null,
};
const borrador = {
  version: 2, autor, fecha: "2026-10-03T15:40:00Z", confirmada: false, excepcion: false,
  motivo: null, evaluacion,
};
const confirmada = {
  ...borrador, version: 3, confirmada: true, excepcion: true, motivo: "Cotejado contra la página dos",
  evaluacion: { ...evaluacion, anterior: 2, resultado: "correccion", cambio: true, modeloReportado: false },
};
const boton = () => screen.getByRole("button", { name: /historial del cotejo/i });
afterEach(() => vi.resetAllMocks());

it("conserva responsables y huellas por versión y vuelve a consultar al abrir", async () => {
  rpc.mockResolvedValueOnce({ data: [confirmada, borrador] }).mockResolvedValueOnce({ data: [] });
  render(<HistorialCotejoPdf cuenta="banco" id={id} />);
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(boton());
  const lista = await screen.findByRole("list", { name: "Historial del cotejo" });
  expect(rpc).toHaveBeenCalledWith("banco_estado_pdf", {
    p_cuenta: "banco", p_accion: "historial", p_datos: { id },
  });
  expect(boton()).toHaveAttribute("aria-expanded", "true");
  expect(lista).toHaveTextContent("Versión 3 · Confirmada");
  expect(lista).toHaveTextContent("Versión 2 · Borrador");
  expect(lista).toHaveTextContent(confirmada.motivo);
  expect(lista).toHaveTextContent("No se recibió identificación del modelo usado");
  expect(lista).toHaveTextContent("El proveedor informó el modelo usado");
  for (const referencia of [autor, evaluacion.soporte, evaluacion.inicial, evaluacion.lectura]) {
    expect(lista).toHaveTextContent(referencia);
  }
  fireEvent.click(boton());
  expect(boton()).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("list")).toBeNull();
  fireEvent.click(boton());
  expect(await screen.findByText(/No hay cotejos registrados/)).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("oculta los errores privados y descarta una respuesta posterior al cambio de sesión", async () => {
  let responder!: (value: { data: typeof borrador[] }) => void;
  rpc.mockResolvedValueOnce({ error: { message: "detalle-interno" } })
    .mockReturnValueOnce(new Promise(resolve => { responder = resolve; }));
  render(<HistorialCotejoPdf cuenta="banco" id={id} />);
  fireEvent.click(boton());
  const alerta = await screen.findByRole("alert");
  expect(alerta).toHaveTextContent("revisa tus permisos");
  expect(alerta).not.toHaveTextContent("detalle-interno");
  fireEvent.click(boton());
  expect(boton()).toBeDisabled();
  expect(screen.queryByRole("alert")).toBeNull();
  revokeAuthOperations();
  await act(async () => { responder({ data: [borrador] }); });
  expect(screen.queryByRole("list")).toBeNull();
  expect(screen.queryByText(/Versión 2/)).toBeNull();
});
