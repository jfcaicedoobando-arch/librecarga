import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const downloadMocks = vi.hoisted(() => ({
  descargarBlob: vi.fn<(blob: Blob, nombre: string) => void>(),
}));

vi.mock("@/lib/downloadBlob", () => ({
  descargarBlob: (blob: Blob, nombre: string) => downloadMocks.descargarBlob(blob, nombre),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: vi.fn(),
  notifyWarning: vi.fn(),
  notifyError: vi.fn(),
}));

import { csvTexto } from "@/lib/aging/reportScope";
import { exportarCxpCsv } from "@/features/cxp/routes/_helpers/exportarCxpCsv";
import { exportToCsv } from "@/generators/exportCsv";
import { sanitizeStorageKey, sanitizeFileName, buildEmbarqueDocPath } from "@/lib/storage";
import { scrubTelemetryData } from "@/lib/observability/scrubTelemetryData";
import { scrubPii, isSensitiveApiUrl } from "@/lib/observability/piiScrub";
import { decodeHtmlEntities } from "@/lib/formatters/decodeHtmlEntities";
import { calcularSaldoFactura } from "@/lib/financial/saldoFactura";
import { sumarEnMoneda } from "@/lib/financial/costosUSD";
import { sumarEnMxn } from "@/lib/financial/convertir";
import { multiplicadorOrigenDestino, parTc } from "@/lib/financial/tcPar";
import { cargoEnMonedaCuenta } from "@/lib/financial/cargoEnMonedaCuenta";
import { quoteOrValue, orIlike } from "@/lib/search/ilike";
import { isRetryableQueryError } from "@/lib/query/queryClient";
import { fetchWithRetry } from "@/lib/net/fetchWithRetry";
import { chunkIds } from "@/lib/supabase/chunkedIn";
import { isDynamicImportErrorMessage } from "@/lib/errors/dynamicImportError";
import { esFestivoMx } from "@/lib/date/festivosMx";
import {
  formatCurrency,
  formatCurrencySafe,
  formatNumber,
  formatPercent,
  fraccionAPorcentaje,
  porcentajeEntero,
} from "@/lib/formatters/numbers";
import {
  formatDateTimeShort,
  formatFechaEs,
  formatFechaHora,
  formatFechaHoraCorta,
  formatFechaHoraTexto,
  formatFechaLarga,
  formatFechaSegura,
} from "@/lib/formatters";
import { diffDiasMx, limitesDiaMx } from "@/lib/date/mx";
import { estaPorVencer, esAccionable } from "@/lib/domain/vencimiento";
import { calcularDiasVencidoFactura } from "@/lib/domain/facturaDiasVencido";
import { bucketDeDias } from "@/lib/aging/buckets";
import type { FacturaCxP } from "@/features/cxp/services";

beforeEach(() => {
  downloadMocks.descargarBlob.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Wave 5B · CSV injection, alignment & BOM", () => {
  it("csvTexto neutraliza fórmulas antes de entrecomillar", () => {
    expect(csvTexto('=HYPERLINK("https://evil")')).toBe('"\'=HYPERLINK(""https://evil"")"');
    expect(csvTexto("+1+1")).toBe("\"'+\"1+1\"".replace('+"', "+"));
    expect(csvTexto("+1+1")).toBe('"\'+1+1"');
  });

  it("exportarCxpCsv exporta montos con toFixed(2), neutraliza fórmulas y agrega BOM", async () => {
    const row = {
      folio_interno: "CXP-01",
      folio_proveedor: "=CMD|'/C calc'!A0",
      proveedor_nombre: "+Proveedor, S.A.",
      fecha_emision: "2026-11-01",
      fecha_vencimiento: "2026-11-30",
      moneda: "MXN",
      total: 12345.67,
      pagado: 1000,
      saldo: 11345.67,
      estatus: "Pendiente",
    } as unknown as FacturaCxP;

    exportarCxpCsv([row]);
    expect(downloadMocks.descargarBlob).toHaveBeenCalledTimes(1);
    const [blob] = downloadMocks.descargarBlob.mock.calls[0];
    const bomBytes = new Uint8Array(await blob.arrayBuffer()).slice(0, 3);
    expect(Array.from(bomBytes)).toEqual([0xEF, 0xBB, 0xBF]);
    const text = await blob.text();
    expect(text).toContain("'=CMD|'/C calc'!A0");
    expect(text).toContain('"\'+Proveedor, S.A."');
    expect(text).toContain("12345.67,1000.00,11345.67,Pendiente");
  });

  it("exportToCsv bloquea bypasses numéricos (+telefono, \\t123, +1e5) y cita \\r", async () => {
    exportToCsv(
      "out.csv",
      [
        { key: "tel", label: "Tel" },
        { key: "tab", label: "Tab" },
        { key: "sci", label: "Sci" },
        { key: "cr", label: "Cr" },
        { key: "num", label: "Num" },
      ],
      [{ tel: "+525512345678", tab: "\t123", sci: "+1e5", cr: "a\rb", num: -42.5 }],
    );
    const [blob] = downloadMocks.descargarBlob.mock.calls[0];
    const text = await blob.text();
    expect(text).toContain("'+525512345678");
    expect(text).toContain("'\t123");
    expect(text).toContain("'+1e5");
    expect(text).toContain('"a\rb"');
    expect(text).toContain(",-42.5");
  });
});

describe("Wave 5B · Storage path traversal", () => {
  it("rechaza segmentos . y .. y colapsa secuencias ..", () => {
    expect(sanitizeStorageKey("..")).toBe("_");
    expect(sanitizeStorageKey(".")).toBe("_");
    expect(sanitizeStorageKey("...")).toBe("_");
    expect(sanitizeStorageKey("foo..bar")).toBe("foo_bar");
    expect(sanitizeStorageKey(".hidden.")).toBe("hidden");
    expect(sanitizeFileName("..")).toBe("_");
    expect(sanitizeFileName(".")).toBe("_");
    const path = buildEmbarqueDocPath("..", "..", "../secret.pdf");
    expect(path.split("/")).not.toContain("..");
    expect(path.split("/")).not.toContain(".");
  });
});

describe("Wave 5B · Telemetry PII & crash guards", () => {
  it("scrubTelemetryData serializa Invalid Date sin lanzar RangeError", () => {
    expect(() => scrubTelemetryData({ d: new Date("invalid") })).not.toThrow();
    expect(scrubTelemetryData({ d: new Date("invalid") })).toEqual({ d: "[Invalid Date]" });
  });

  it("piiScrub redacta CURP en minúsculas y cubre nuevas rutas/tablas sensibles", () => {
    expect(scrubPii("curp gode900101hdfxyz01")).toBe("curp [CURP]");
    expect(isSensitiveApiUrl("/rest/v1/crm_leads")).toBe(true);
    expect(isSensitiveApiUrl("/rest/v1/rpc/mi_rpc")).toBe(true);
    expect(isSensitiveApiUrl("/functions/v1/client-error-log")).toBe(true);
    expect(isSensitiveApiUrl("/rest/v1/puertos")).toBe(false);
  });

  it("decodeHtmlEntities no lanza con code points fuera de rango", () => {
    expect(() => decodeHtmlEntities("&#9999999;&#xFFFFFF;")).not.toThrow();
    expect(decodeHtmlEntities("&#9999999;&#xFFFFFF;")).toBe("&#9999999;&#xFFFFFF;");
  });
});

describe("Wave 5B · Financial utils", () => {
  it("calcularSaldoFactura no fabrica notasCredito=totalFactura en facturas canceladas con saldoServidor=0", () => {
    const r = calcularSaldoFactura(10_000, [], [], "Cancelada", 0);
    expect(r.saldo).toBe(0);
    expect(r.notasCredito).toBe(0);
  });

  it("sumarEnMoneda permite MXN+EUR hacia MXN sin tcUSD y redondea half-away-from-zero", () => {
    const r = sumarEnMoneda(
      [
        { monto: 100, moneda: "MXN" },
        { monto: 10, moneda: "EUR" },
      ],
      "MXN",
      0,
      20,
    );
    expect(r.total).toBe(300);

    const neg = sumarEnMoneda(
      [
        { monto: -10.005, moneda: "USD" },
        { monto: 0, moneda: "MXN" },
      ],
      "USD",
      20,
      22,
    );
    expect(neg.total).toBe(-10.01);
  });

  it("sumarEnMxn evita drift flotante y NaN en excluidos", () => {
    const res = sumarEnMxn(
      [
        { monto: 0.1, moneda: "MXN" },
        { monto: 0.2, moneda: "MXN" },
        { monto: Number.NaN, moneda: "USD" },
        { monto: 10, moneda: "USD" },
      ],
      (x) => x,
    );
    expect(res.total).toBe(0.3);
    expect(res.sinTipoCambio).toBe(2);
    expect(res.excluidoPorMoneda.USD).toBe(10);
  });

  it("multiplicadorOrigenDestino y cargoEnMonedaCuenta rechazan Infinity/NaN", () => {
    expect(multiplicadorOrigenDestino(parTc("USD", "MXN"), "USD", Number.POSITIVE_INFINITY)).toBeNull();
    expect(cargoEnMonedaCuenta(Number.NaN, "USD", "MXN", 17)).toBeNull();
    expect(cargoEnMonedaCuenta(100, "USD", "MXN", 17.1234)).toBe(1712.34);
  });
});

describe("Wave 5B · Search, retry, chunks & dynamicImportError", () => {
  it("ilike escapa \\ y \" con sintaxis PostgREST", () => {
    expect(quoteOrValue('20" box\\1')).toBe('"20\\" box\\\\1"');
    expect(orIlike(["nombre"], 'x"y')).toBe('nombre.ilike."%x\\"y%"');
  });

  it("isRetryableQueryError descarta errores de negocio, 4xx (excepto 408/429), PGRST* y SQLSTATE no transitorio", () => {
    expect(isRetryableQueryError({ status: 401 })).toBe(false);
    expect(isRetryableQueryError({ status: 404 })).toBe(false);
    expect(isRetryableQueryError({ status: 408 })).toBe(true);
    expect(isRetryableQueryError({ status: 429 })).toBe(true);
    expect(isRetryableQueryError({ status: 503 })).toBe(true);
    expect(isRetryableQueryError({ code: "PGRST116" })).toBe(false);
    expect(isRetryableQueryError({ code: "42501" })).toBe(false);
    expect(isRetryableQueryError({ code: "23505" })).toBe(false);
    expect(isRetryableQueryError({ code: "P0001" })).toBe(false);
  });

  it("fetchWithRetry reintenta Load failed de Safari, cancela body descartado y respeta abort del caller", async () => {
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    const fetchSpy = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Load failed"))
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ "Retry-After": "0" }),
        body: { cancel: cancelSpy },
      } as unknown as Response)
      .mockResolvedValueOnce({ ok: true, status: 200 } as unknown as Response);
    vi.stubGlobal("fetch", fetchSpy);

    const res = await fetchWithRetry("https://x/y", { method: "GET" }, { backoffMs: [1, 1] });
    expect(res.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    const ctrl = new AbortController();
    ctrl.abort(new DOMException("cancelado", "AbortError"));
    const abortFetch = vi.fn();
    vi.stubGlobal("fetch", abortFetch);
    await expect(
      fetchWithRetry("https://x/y", { method: "GET", signal: ctrl.signal }),
    ).rejects.toThrow();
    expect(abortFetch).not.toHaveBeenCalled();
  });

  it("chunkIds rechaza size <= 0", () => {
    expect(() => chunkIds(["a", "b"], 0)).toThrow(RangeError);
    expect(() => chunkIds(["a", "b"], -2)).toThrow(RangeError);
  });

  it("isDynamicImportErrorMessage acota reading 'default' a TypeError sobre undefined", () => {
    expect(isDynamicImportErrorMessage("Cannot read properties of undefined (reading 'default')")).toBe(true);
    expect(isDynamicImportErrorMessage("Error reading 'default' config")).toBe(false);
    expect(isDynamicImportErrorMessage("Cannot read properties of null (reading 'default')")).toBe(false);
  });
});

describe("Wave 5B · Dates, numbers & aging", () => {
  it("festivosMx usa 1 de octubre desde 2024 y conserva 1 de diciembre antes", () => {
    expect(esFestivoMx("2024-10-01")).toBe(true);
    expect(esFestivoMx("2024-12-01")).toBe(false);
    expect(esFestivoMx("2030-10-01")).toBe(true);
    expect(esFestivoMx("2018-12-01")).toBe(true);
  });

  it("limitesDiaMx incluye hasta .999Z y diffDiasMx cuenta días civiles exactos", () => {
    const { fin } = limitesDiaMx(new Date("2026-06-16T03:00:00Z"));
    expect(fin.endsWith(".999Z")).toBe(true);
    expect(diffDiasMx("2026-04-04", "2026-04-05")).toBe(1);
  });

  it("formatters de fecha anclan date-only y protegen contra Invalid Date", () => {
    expect(formatFechaSegura("2026-07-28")).toBe("28/07/2026");
    expect(formatFechaLarga("2026-07-28")).toContain("28 de julio");
    for (const fn of [
      formatDateTimeShort,
      formatFechaEs,
      formatFechaHora,
      formatFechaHoraTexto,
      formatFechaLarga,
      formatFechaHoraCorta,
    ]) {
      expect(fn("fecha-invalida")).not.toBe("Invalid Date");
    }
  });

  it("numbers, vencimiento, facturaDiasVencido y buckets protegen null/\"\"/NaN/Infinity", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent("" as unknown as number)).toBe("—");
    expect(fraccionAPorcentaje(null)).toBeNull();
    expect(porcentajeEntero(null, 100)).toBeNull();
    expect(formatCurrencySafe(null)).toBe("—");
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatCurrency(Number.NaN)).toBe("—");
    expect(() => formatCurrency(10, "INVALID")).not.toThrow();

    expect(estaPorVencer(null)).toBe(false);
    expect(estaPorVencer(undefined)).toBe(false);
    expect(estaPorVencer(Number.NaN)).toBe(false);
    expect(esAccionable(null)).toBe(false);
    expect(calcularDiasVencidoFactura("no-fecha")).toBeNull();
    expect(bucketDeDias(Number.NaN)).toBe("vigente");
    expect(bucketDeDias(Number.POSITIVE_INFINITY)).toBe("vigente");
  });
});
