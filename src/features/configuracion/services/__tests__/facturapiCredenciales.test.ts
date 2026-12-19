import { beforeEach, describe, expect, it, vi } from "vitest";

const chain = {
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
};
const fromMock = vi.fn((_table: string) => chain);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => fromMock(table) },
}));
vi.mock("@/services/bitacora/registrar", () => ({
  registrarActividad: vi.fn().mockResolvedValue(undefined),
}));

import { fetchFacturapiCredenciales } from "../facturapiCredenciales";

beforeEach(() => {
  fromMock.mockClear();
  chain.select.mockReset().mockReturnValue(chain);
  chain.eq.mockReset().mockReturnValue(chain);
  chain.maybeSingle.mockReset().mockResolvedValue({
    data: { organization_id: "org-1", ambiente: "sandbox" },
    error: null,
  });
});

describe("fetchFacturapiCredenciales", () => {
  it("selecciona columnas explícitas sin secretos ni vault_id", async () => {
    const row = await fetchFacturapiCredenciales("org-1");
    expect(row).toEqual({ organization_id: "org-1", ambiente: "sandbox" });
    expect(fromMock).toHaveBeenCalledWith("facturapi_credenciales");
    expect(chain.eq).toHaveBeenCalledWith("organization_id", "org-1");
    const selectArg = chain.select.mock.calls[0][0] as string;
    expect(selectArg).not.toBe("*");
    const cols = selectArg.split(",").map((c) => c.trim());
    expect(cols).toContain("organization_id");
    expect(cols).toContain("ambiente");
    expect(cols).toContain("api_key_sandbox_last4");
    expect(cols).toContain("api_key_live_last4");
    expect(cols).not.toContain("webhook_secret");
    expect(cols).not.toContain("webhook_secret_live");
    expect(cols).not.toContain("webhook_secret_sandbox");
    expect(cols).not.toContain("api_key_sandbox_vault_id");
    expect(cols).not.toContain("api_key_live_vault_id");
  });
});
