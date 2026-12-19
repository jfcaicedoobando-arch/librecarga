import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { useSuperAdminOrgs } from "../useSuperAdminOrgs";

const rpc = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn(async () => "a") }));
const drafts = vi.hoisted(() => ({
  clearAllDrafts: vi.fn(),
  clearAllEmbarqueDrafts: vi.fn(),
  clearSessionBrowserState: vi.fn(),
}));
vi.mock("@/services/organization", () => ({
  getSuperAdminOrg: rpc.get,
  setSuperAdminOrg: rpc.set,
  listActiveOrganizations: async () => [{ id: "a" }, { id: "b" }],
}));
vi.mock("@/lib/auth/clearSessionDrafts", () => drafts);
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  rpc.get.mockResolvedValue("a");
});

it("conserva el tenant confirmado mientras hay un cambio pendiente y evita escrituras solapadas", async () => {
  let confirmar!: () => void;
  rpc.set.mockImplementationOnce(() => new Promise<void>((resolve) => { confirmar = resolve; }));
  const { result } = renderHook(() => useSuperAdminOrgs("admin"), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.activeId).toBe("a"));
  let pendiente!: Promise<boolean>;
  act(() => { pendiente = result.current.cambiarTenant("b"); });
  expect(result.current.activeId).toBe("a");
  expect(result.current.loading).toBe(true);
  expect(await result.current.cambiarTenant(null)).toBe(false);
  expect(rpc.set).toHaveBeenCalledTimes(1);
  await act(async () => { confirmar(); expect(await pendiente).toBe(true); });
  expect(result.current.activeId).toBe("b");
  expect(drafts.clearAllDrafts).toHaveBeenCalledOnce();
  expect(drafts.clearAllEmbarqueDrafts).toHaveBeenCalledOnce();
  expect(drafts.clearSessionBrowserState).toHaveBeenCalledOnce();
});

it("un rechazo mantiene el tenant confirmado", async () => {
  rpc.set.mockRejectedValueOnce(new Error("fallo"));
  const { result } = renderHook(() => useSuperAdminOrgs("admin"), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.activeId).toBe("a"));
  await act(async () => { expect(await result.current.cambiarTenant("b")).toBe(false); });
  expect(result.current.activeId).toBe("a");
  expect(result.current.loading).toBe(false);
  expect(drafts.clearAllDrafts).not.toHaveBeenCalled();
});

it("TR116-001 al recuperar foco vuelve al selector si el servidor confirma otra organización", async () => {
  rpc.get.mockResolvedValue("a");
  const { result } = renderHook(() => useSuperAdminOrgs("admin"), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.activeId).toBe("a"));
  rpc.get.mockResolvedValueOnce("b");
  act(() => { window.dispatchEvent(new Event("focus")); });
  await waitFor(() => expect(result.current.activeId).toBeNull());
  expect(drafts.clearAllDrafts).toHaveBeenCalledOnce();
  expect(drafts.clearAllEmbarqueDrafts).toHaveBeenCalledOnce();
  expect(drafts.clearSessionBrowserState).toHaveBeenCalledOnce();
});
