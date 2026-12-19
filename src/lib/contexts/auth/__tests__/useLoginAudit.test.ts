import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const { mockInsert, mockSession } = vi.hoisted(() => ({
  mockInsert: vi.fn(),
  mockSession: {
    getItem: vi.fn<(k: string) => string | null>(() => null),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  },
}));

vi.mock("@/features/auth/services/loginAudit", () => ({ insertLoginAudit: mockInsert }));
vi.mock("@/lib/browserStorage", () => ({
  safeSessionStorage: mockSession,
  loginLoggedKey: (id: string) => `lc:login-logged:${id}`,
}));

import { useLoginAudit } from "../useLoginAudit";
import type { User } from "@supabase/supabase-js";

const FAKE_USER = { id: "u1", email: "test@test.com" } as User;

import { afterEach } from "vitest";

beforeEach(() => {
  vi.clearAllMocks();
  mockSession.getItem.mockReset();
  mockSession.getItem.mockReturnValue(null);
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); });

describe("useLoginAudit", () => {
  it("registra login al recibir evento SIGNED_IN y escribe sessionStorage dentro del timeout", () => {
    mockSession.getItem.mockReturnValue(null);
    renderHook(() => useLoginAudit(FAKE_USER, "SIGNED_IN"));
    expect(mockSession.setItem).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(200); });
    expect(mockSession.setItem).toHaveBeenCalledWith("lc:login-logged:u1", "1");
    expect(mockInsert).toHaveBeenCalledWith("u1", "test@test.com");
  });

  it("no registra login ni marca sessionStorage si se desmonta antes del timeout", () => {
    const { unmount } = renderHook(() => useLoginAudit(FAKE_USER, "SIGNED_IN"));
    unmount();
    act(() => { vi.advanceTimersByTime(200); });
    expect(mockSession.setItem).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("reinicia la guarda ante SIGNED_OUT o cambio de usuario", () => {
    const user2 = { id: "u2", email: "u2@test.com" } as User;
    const { rerender } = renderHook(
      ({ user, event }: { user: User | null; event: "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED" | null }) =>
        useLoginAudit(user, event),
      {
        initialProps: {
          user: FAKE_USER as User | null,
          event: "SIGNED_IN" as "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED" | null,
        },
      },
    );
    act(() => { vi.advanceTimersByTime(200); });
    expect(mockInsert).toHaveBeenCalledTimes(1);

    rerender({ user: null, event: "SIGNED_OUT" });
    rerender({ user: FAKE_USER, event: "SIGNED_IN" });
    act(() => { vi.advanceTimersByTime(200); });
    expect(mockInsert).toHaveBeenCalledTimes(2);

    rerender({ user: user2, event: "SIGNED_IN" });
    act(() => { vi.advanceTimersByTime(200); });
    expect(mockInsert).toHaveBeenCalledTimes(3);
    expect(mockInsert).toHaveBeenLastCalledWith("u2", "u2@test.com");
  });

  it("no registra login si ya existe entrada en sessionStorage", () => {
    mockSession.getItem.mockReturnValue("1");
    renderHook(() => useLoginAudit(FAKE_USER, "SIGNED_IN"));
    act(() => { vi.advanceTimersByTime(200); });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("clearLoginAudit elimina la clave de sessionStorage", () => {
    const { result } = renderHook(() => useLoginAudit(null, null));
    result.current.clearLoginAudit("u1");
    expect(mockSession.removeItem).toHaveBeenCalledWith("lc:login-logged:u1");
  });
});
