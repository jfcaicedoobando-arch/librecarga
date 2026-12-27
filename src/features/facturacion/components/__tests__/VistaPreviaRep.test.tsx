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
