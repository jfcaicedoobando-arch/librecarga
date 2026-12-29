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
