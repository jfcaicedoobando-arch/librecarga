import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EstadoPdf } from "../../services/estadoPdf";
import { comenzarLectura, reanudarLectura } from "../lecturasInterrumpidas";

const pdf: EstadoPdf = {
  id: "cc95865c-692b-4b92-81cc-fefc798cf3b7", status: "received", lectura: null, version: 1,
  deliveredVersion: 0, from: "2026-01-01", to: "2026-01-31", currency: "MXN", support: "sha256:" + "a".repeat(64),
};
const key = "lc:pdf:lectura:" + pdf.id;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  localStorage.removeItem(key);
});

it("al interrumpirse la lectura conserva la marca hasta el turno siguiente sin duplicar el intento", () => {
  const finalizar = comenzarLectura(pdf.id);
  finalizar(false);
  expect(localStorage.getItem(key)).toBe(String(Date.now()));
  expect(reanudarLectura(pdf)).toBe(false);
  vi.runOnlyPendingTimers();
  expect(localStorage.getItem(key)).toBeNull();
  expect(reanudarLectura(pdf)).toBe(false);
});

it("limpia inmediatamente una lectura guardada y respeta la lectura más reciente", () => {
  const anterior = comenzarLectura(pdf.id);
  anterior(false);
  vi.advanceTimersByTime(1);
  const finalizar = comenzarLectura(pdf.id);
  finalizar(true);
  expect(localStorage.getItem(key)).toBeNull();
  const otra = comenzarLectura(pdf.id);
  const reciente = String(Date.now() + 1);
  localStorage.setItem(key, reciente);
  otra(true);
  expect(localStorage.getItem(key)).toBe(reciente);
});

it("una limpieza tardía no borra la marca de un reintento activo", () => {
  comenzarLectura(pdf.id)(false);
  vi.setSystemTime(Date.now() + 1);
  const finalizar = comenzarLectura(pdf.id);
  vi.runOnlyPendingTimers();
  expect(reanudarLectura(pdf)).toBe(false);
  expect(localStorage.getItem(key)).not.toBeNull();
  finalizar(true);
});

it("sólo reanuda una vez el original pendiente y descarta marcas caducas o de otra versión", () => {
  localStorage.setItem(key, String(Date.now() - 86400000));
  expect(reanudarLectura(pdf)).toBe(false);
  localStorage.setItem(key, String(Date.now()));
  expect(reanudarLectura({ ...pdf, version: 2 })).toBe(false);
  localStorage.setItem(key, String(Date.now()));
  expect(reanudarLectura(pdf)).toBe(true);
  expect(reanudarLectura(pdf)).toBe(false);
});
