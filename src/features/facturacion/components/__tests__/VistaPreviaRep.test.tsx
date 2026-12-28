import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { VistaPreviaRep } from "../VistaPreviaRep";

const h = vi.hoisted(() => ({
  sesion: true, cargar: vi.fn(), hoja: vi.fn(), pintar: vi.fn(), cancelar: vi.fn(), cerrar: vi.fn(),
}));
vi.mock("unpdf/pdfjs", () => ({ getDocument: h.cargar }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ isCurrent: () => h.sesion }) }));

function abrir() {
  const blob = new Blob(["PDF"]);
  Object.defineProperty(blob, "arrayBuffer", { value: async () => new ArrayBuffer(3) });
  return render(<VistaPreviaRep blob={blob} url="blob:rep" title="Complemento de pago P15" />);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.sesion = true;
  h.cerrar.mockResolvedValue(undefined);
  h.pintar.mockReturnValue({ promise: Promise.resolve(), cancel: h.cancelar });
  h.hoja.mockResolvedValue({ getViewport: () => ({ width: 670, height: 850 }), render: h.pintar });
  h.cargar.mockReturnValue({ promise: Promise.resolve({ numPages: 2, getPage: h.hoja }), destroy: h.cerrar });
});

it("muestra el REP sin lector nativo, pagina y libera el documento al cerrar", async () => {
  const { unmount } = abrir();
  expect(await screen.findByRole("img", { name: /P15 · Página 1/ })).toBeVisible();
  expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
  expect(await screen.findByRole("img", { name: /Página 2/ })).toBeVisible();
  expect(screen.getByRole("button", { name: "Página siguiente" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Página anterior" }));
  expect(await screen.findByRole("img", { name: /Página 1/ })).toBeVisible();
  expect(h.cargar).toHaveBeenCalledOnce();
  expect(h.cargar).toHaveBeenCalledWith({ data: new Uint8Array(3), useWorkerFetch: false, useWasm: false });
  expect(h.hoja.mock.calls.map(c => c[0])).toEqual([1, 2, 1]);
  unmount();
  expect(h.cerrar).toHaveBeenCalledOnce();
  expect(h.cancelar).toHaveBeenCalled();
});

it.each(["archivo", "página"])("conserva la salida al PDF si falla la lectura de %s", async etapa => {
  if (etapa === "archivo") h.cargar.mockImplementationOnce(() => { throw Error("PDF"); });
  else h.hoja.mockRejectedValueOnce(Error("PDF"));
  abrir();
  expect(await screen.findByRole("alert")).toHaveTextContent(/descárgalo/);
  expect(screen.getByRole("link", { name: "Abrir PDF" })).toHaveAttribute("href", "blob:rep");
  expect(screen.queryByRole("img")).toBeNull();
});

it("ignora resultados de otra sesión antes de dibujar", async () => {
  h.hoja.mockImplementationOnce(async () => { h.sesion = false; return {}; });
  abrir();
  await waitFor(() => expect(h.hoja).toHaveBeenCalled());
  expect(h.pintar).not.toHaveBeenCalled();
});

it("amplía hasta el 300 %, conserva el zoom al paginar y vuelve al ancho inicial", async () => {
  abrir();
  const boton = (name: string) => screen.getByRole("button", { name });
  await screen.findByRole("img");
  expect(boton("Reducir")).toBeDisabled();
  fireEvent.click(boton("Ampliar"));
  fireEvent.click(boton("Ampliar"));
  expect(screen.getByRole("img")).toHaveClass("w-[200%]");
  fireEvent.click(boton("Página siguiente"));
  expect(await screen.findByRole("img", { name: /Página 2/ })).toHaveClass("w-[200%]");
  fireEvent.click(boton("Ampliar"));
  fireEvent.click(boton("Ampliar"));
  expect(boton("Ampliar")).toBeDisabled();
  fireEvent.click(boton("Reducir"));
  expect(boton("Ajustar al ancho")).toHaveTextContent("250%");
  fireEvent.click(boton("Ajustar al ancho"));
  expect(screen.getByRole("img")).toHaveClass("w-full");
});

it("lee texto local por página y conserva el lienzo si la extracción falla", async () => {
  const getTextContent = vi.fn()
    .mockResolvedValueOnce({ items: [{ str: "REP-52", hasEOL: true }, { type: "endMarkedContent" }, { str: "MXN 50.25" }] })
    .mockRejectedValueOnce(Error("sin texto"));
  h.hoja.mockResolvedValue({ getViewport: () => ({ width: 670, height: 850 }), render: h.pintar, getTextContent });
  abrir();
  await screen.findByRole("img");
  fireEvent.click(screen.getByRole("button", { name: "Ver texto" }));
  expect(await screen.findByText(/REP-52 MXN 50.25/)).toBeVisible();
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
  expect(await screen.findByText(/no tiene texto/)).toBeVisible();
  expect(screen.queryByText(/REP-52/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Ver PDF" }));
  expect(await screen.findByRole("img", { name: /Página 2/ })).toBeVisible();
});
