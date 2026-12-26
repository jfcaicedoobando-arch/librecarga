import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useAutorEvento } from "./useAutorEvento";

const sesion = vi.hoisted(() => vi.fn());
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: sesion }));

it("identifica sólo al autor autenticado y conserva el nombre disponible", () => {
  sesion.mockReturnValue({ user: { id: "yo", email: "yo@example.org", user_metadata: { full_name: " Ana " } } });
  expect(renderHook(() => useAutorEvento("otro")).result.current).toBeUndefined();
  expect(renderHook(() => useAutorEvento("yo")).result.current).toBe("Ana");
  sesion.mockReturnValue({ user: { id: "yo", email: "yo@example.org" } });
  expect(renderHook(() => useAutorEvento("yo")).result.current).toBe("yo@example.org");
});
