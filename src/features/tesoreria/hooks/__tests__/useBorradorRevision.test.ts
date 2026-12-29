import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useBorradorRevision } from "../useBorradorRevision";

it.each(["pago", "traspaso"] as const)("conserva el cambio en %s al vaciar el reparto y viceversa", seccion => {
  const editar = vi.fn();
  const { result } = renderHook(() => useBorradorRevision(editar));
  const otro = result.current.editarSeccion(seccion);
  const reparto = result.current.editarSeccion("reparto");
  otro(true);
  reparto(true);
  reparto(false);
  expect(editar).toHaveBeenLastCalledWith(true);
  reparto(true);
  otro(false);
  expect(editar).toHaveBeenLastCalledWith(true);
  reparto(false);
  expect(editar).toHaveBeenLastCalledWith(false);
});

it("el motivo del traspaso se limpia al confirmar y conserva las demás ediciones", () => {
  const editar = vi.fn();
  const { result } = renderHook(() => useBorradorRevision(editar));
  const campo = document.createElement("textarea");
  const panel = document.createElement("fieldset");
  panel.dataset.traspaso = "";
  panel.append(campo);
  const evento = { target: campo };
  const traspaso = result.current.editarSeccion("traspaso");
  result.current.capturar(evento, null);
  traspaso(true);
  expect(editar).toHaveBeenCalledTimes(1);
  traspaso(false);
  expect(editar).toHaveBeenLastCalledWith(false);
  campo.remove();
  result.current.capturar(evento, null);
  traspaso(false);
  expect(editar).toHaveBeenLastCalledWith(true);
});
