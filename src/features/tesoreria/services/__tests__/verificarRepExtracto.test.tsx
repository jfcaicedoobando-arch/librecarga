import { beforeEach, expect, it, vi } from "vitest";
import { MARCA_REP } from "../../domain/soporteRep";
import { guardarAviso, vincularReparto } from "../expedienteCobro";
import { verificarRepExtracto } from "../verificarRepExtracto";

const { actual, datos, filtro, ids, rpc } = vi.hoisted(() => ({
  actual: vi.fn(), datos: vi.fn(), filtro: vi.fn().mockReturnThis(), ids: vi.fn().mockReturnThis(), rpc: vi.fn(),
}));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({ organizationId: "org", assertCurrent: actual }),
}));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: filtro, in: ids, is: datos }) }) },
}));

function fila(i: number) {
  const id = "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
  return { id, fecha_pago: "2026-11-09", uuid_rep: id, folio_rep: i, serie_rep: "P", estado_rep: "Timbrado",
    rep_cancellation_status: "none", rep_cancelado_en: null };
}
const clave = (filas: ReturnType<typeof fila>[]) => JSON.stringify({
  pagos: filas.map(p => ({ id: p.id, rep: "P" + p.folio_rep, fecha: p.fecha_pago })),
});
const cobros = [fila(1), fila(2)];
const extracto = clave(cobros);
const motivo = "Justificación de prueba";
const solicitud = { expediente: true, partidas: [{ linea: "l" }], avisoId: "exp" };
const pdf = new File(["%PDF-1.5 %%EOF"], "respaldo.pdf", { type: "application/pdf" });
const anexo = { linea: "l", partidas: [{ movimiento: "lote", importe: 15 }], version: 1, pdf, motivo, extracto };

beforeEach(() => {
  vi.clearAllMocks();
  datos.mockResolvedValue({ data: cobros, error: null });
  rpc.mockResolvedValue({ data: { ok: true } });
});

it("limita la lectura a cobros activos de la empresa y no envía la clave local al servidor", async () => {
  await guardarAviso(anexo);
  await vincularReparto({ ...solicitud, extracto });
  expect(filtro).toHaveBeenCalledWith("organization_id", "org");
  expect(ids).toHaveBeenCalledWith("id", cobros.map(p => p.id));
  expect(datos).toHaveBeenCalledWith("deleted_at", null);
  expect(datos).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls[0][1].p_datos).toMatchObject({ motivo: MARCA_REP + motivo });
  expect(rpc.mock.calls[0][1].p_datos).not.toHaveProperty("extracto");
  expect(rpc.mock.calls[1][1]).toEqual({ p_linea: "l", p_accion: "confirmar", p_datos: solicitud });
});

it.each([
  { uuid_rep: null }, { uuid_rep: "inválido" }, { estado_rep: "Cancelado" }, { folio_rep: null },
  { serie_rep: "X" }, { fecha_pago: "2026-11-11" }, { rep_cancelado_en: "2026-01-01" }, { rep_cancellation_status: "pending" },
  { rep_cancellation_status: "verifying" }, { rep_cancellation_status: "accepted" },
])("impide guardar o vincular si cambió el timbre %j", async cambio => {
  datos.mockResolvedValue({ data: [cobros[0], { ...cobros[1], ...cambio }] });
  await expect(guardarAviso(anexo)).rejects.toThrow(/REP/);
  await expect(vincularReparto({ ...solicitud, extracto })).rejects.toThrow(/REP/);
  expect(rpc).not.toHaveBeenCalled();
});

it("detiene selecciones repetidas, lecturas incompletas y cambios de sesión", async () => {
  await expect(verificarRepExtracto(clave([fila(1), fila(1)]))).rejects.toThrow(/REP/);
  datos.mockResolvedValueOnce({ data: [fila(1)] }).mockResolvedValueOnce({ error: "error" });
  await expect(verificarRepExtracto(extracto)).rejects.toThrow(/REP/);
  await expect(verificarRepExtracto(extracto)).rejects.toThrow(/REP/);
  actual.mockImplementationOnce(() => { throw new Error("sesión"); });
  await expect(vincularReparto({ ...solicitud, extracto })).rejects.toThrow("sesión");
  expect(rpc).not.toHaveBeenCalled();
});

it("comprueba el último cobro aunque se necesiten varias consultas", async () => {
  const filas = Array.from({ length: 51 }, (_, i) => fila(i + 1));
  datos.mockResolvedValueOnce({ data: filas.slice(0, 50) }).mockResolvedValueOnce({ data: [] });
  await expect(verificarRepExtracto(clave(filas))).rejects.toThrow(/REP/);
  expect(ids).toHaveBeenLastCalledWith("id", [filas[50].id]);
});

it("reserva la marca del soporte y su espacio sin permitir simularla en un aviso", async () => {
  await expect(guardarAviso({ ...anexo, extracto: undefined, motivo: " " + MARCA_REP + motivo })).rejects.toThrow(/justificación/);
  await expect(guardarAviso({ ...anexo, motivo: "X".repeat(500) })).rejects.toThrow(/justificación/);
  expect(rpc).not.toHaveBeenCalled();
});
