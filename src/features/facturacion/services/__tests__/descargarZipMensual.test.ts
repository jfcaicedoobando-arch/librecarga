import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession } },
}));

import {
  descargarZipMensual,
  fetchZipMensual,
  nombreZipMensual,
} from "../descargarZipMensual";

const input = { organizationId: "org-qa", year: 2026, month: 3 };

function spyAnchorClick() {
  const anchors: HTMLAnchorElement[] = [];
  const origCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
    if (tag === "a") {
      const a = origCreate("a");
      vi.spyOn(a, "click").mockImplementation(() => {});
      anchors.push(a);
      return a;
    }
    return origCreate(tag);
  });
  return anchors;
}

beforeEach(() => {
  getSession.mockReset();
  getSession.mockResolvedValue({ data: { session: { access_token: "token-qa" } } });
  vi.stubEnv("VITE_SUPABASE_PROJECT_ID", "proj-qa");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("nombreZipMensual", () => {
  it("aplica padding de dos dígitos al mes", () => {
    expect(nombreZipMensual(2026, 3)).toBe("cfdis-2026-03.zip");
    expect(nombreZipMensual(2026, 12)).toBe("cfdis-2026-12.zip");
  });
});

describe("fetchZipMensual", () => {
  it("falla al descargar ZIP si no hay sesión activa", async () => {
    getSession.mockResolvedValueOnce({ data: { session: null } });
    await expect(fetchZipMensual(input)).rejects.toThrow("Sesión expirada. Vuelve a iniciar sesión.");
  });

  it("propaga errores HTTP con message, error o cuerpo no-JSON", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "Solo Live" }), { status: 412 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "zip_fallo" }), { status: 502 }))
      .mockResolvedValueOnce(new Response("Internal Error", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchZipMensual(input)).rejects.toThrow("Solo Live");
    await expect(fetchZipMensual(input)).rejects.toThrow("zip_fallo");
    await expect(fetchZipMensual(input)).rejects.toThrow("Error 500");
  });

  it("envía POST binario autenticado y devuelve un Blob", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: { "content-type": "application/zip" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const blob = await fetchZipMensual(input);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBe(4);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://proj-qa.supabase.co/functions/v1/facturapi-descargar-zip",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-qa",
        },
        body: JSON.stringify({
          organization_id: "org-qa",
          year: 2026,
          month: 3,
          formato: "binario",
        }),
      }),
    );
  });
});

describe("descargarZipMensual", () => {
  it("descarga vía URL firmada usando filename del servidor o fallback por mes", async () => {
    const anchors = spyAnchorClick();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            url: "https://files.facturapi.io/zips/1.zip",
            filename: "zip-marzo.zip",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            url: "https://files.facturapi.io/zips/2.zip",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await descargarZipMensual(input);
    expect(anchors).toHaveLength(1);
    expect(anchors[0].href).toBe("https://files.facturapi.io/zips/1.zip");
    expect(anchors[0].download).toBe("zip-marzo.zip");
    expect(anchors[0].rel).toBe("noopener noreferrer");
    expect(anchors[0].click).toHaveBeenCalledTimes(1);
    expect(document.body.contains(anchors[0])).toBe(false);

    await descargarZipMensual(input);
    expect(anchors).toHaveLength(2);
    expect(anchors[1].download).toBe("cfdis-2026-03.zip");
    expect(anchors[1].click).toHaveBeenCalledTimes(1);
  });

  it("rechaza respuesta JSON sin URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(descargarZipMensual(input)).rejects.toThrow(
      "El servidor no devolvió una URL de descarga válida.",
    );
  });

  it("rechaza URL firmada con protocolo inválido", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true, url: "javascript:alert(1)" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(descargarZipMensual(input)).rejects.toThrow("URL de descarga inválida.");
  });

  it("hace fallback a descarga binaria con createObjectURL y revoca tras 1000ms", async () => {
    vi.useFakeTimers();
    const anchors = spyAnchorClick();
    const createObjectURL = vi.fn(() => "blob:https://app.local/zip-1");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: { "content-type": "application/zip" },
        }),
      ),
    );

    await descargarZipMensual(input);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchors).toHaveLength(1);
    expect(anchors[0].href).toBe("blob:https://app.local/zip-1");
    expect(anchors[0].download).toBe("cfdis-2026-03.zip");
    expect(anchors[0].click).toHaveBeenCalledTimes(1);
    expect(document.body.contains(anchors[0])).toBe(false);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:https://app.local/zip-1");
  });
});
