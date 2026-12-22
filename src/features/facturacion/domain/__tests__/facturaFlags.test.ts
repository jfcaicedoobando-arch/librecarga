import { describe, it, expect } from "vitest";
import { deriveFacturaFlags, esCreadaConCapacidadTimbrado, FECHA_INICIO_TIMBRADO_SISTEMA } from "@/features/facturacion/domain/facturaFlags";

const POST = "2026-07-15";
const PRE = "2026-06-30";

describe("deriveFacturaFlags", () => {
  it("null / undefined → todos false", () => {
    expect(deriveFacturaFlags(null, true)).toEqual({
      sinTimbrar: false,
      esBorrador: false,
      puedeEditarBorrador: false,
      puedeEliminarBorrador: false,
      puedeTimbrarDesdeSistema: false,
      puedeCancelarCfdi: false,
      puedeSustituirCfdi: false,
      puedeRefacturarReceptor: false,
      puedeRegistrarPago: false,
      repPendiente: false,
      estaCancelada: false,
    });
  });


  it("A3 impide retimbrar ante reserva pendiente incluso sin evaluación fiscal", () => {
    const flags = deriveFacturaFlags({ deleted_at: null, estado: "Borrador", facturapi_id: "PENDING:intento", fecha_emision: POST }, true);
    expect(flags.puedeTimbrarDesdeSistema).toBe(false);
  });

  it("Borrador sin facturapi_id + canEdit + fecha post-corte → editable, eliminable y timbrable", () => {
    expect(
      deriveFacturaFlags(
        { deleted_at: null, estado: "Borrador", facturapi_id: null, uuid_fiscal: null, fecha_emision: POST },
        true,
      ),
    ).toEqual({
      sinTimbrar: true,
      esBorrador: true,
      puedeEditarBorrador: true,
      puedeEliminarBorrador: true,
      puedeTimbrarDesdeSistema: true,
      puedeCancelarCfdi: false,
      puedeSustituirCfdi: false,
      puedeRefacturarReceptor: false,
      puedeRegistrarPago: false,
      repPendiente: false,
      estaCancelada: false,
    });
  });

  it("Timbrada + Emitida + canEdit → puede cancelar y sustituir CFDI", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST },
      true,
    );
    expect(r.puedeCancelarCfdi).toBe(true);
    expect(r.puedeSustituirCfdi).toBe(true);
  });

  it("el borrador fiscal permite timbrar y dar de baja con los conceptos protegidos", () => {
    const flags = deriveFacturaFlags({
      deleted_at: null, estado: "Borrador", fecha_emision: POST, evaluacion_fiscal: { estado: "confirmado" },
    }, true);
    expect(flags).toMatchObject({
      esBorrador: true, puedeEditarBorrador: false, puedeEliminarBorrador: true, puedeTimbrarDesdeSistema: true,
    });
  });

  it("un intento fiscal pendiente deja disponible la recuperación y evita una segunda emisión", () => {
    const flags = deriveFacturaFlags({
      deleted_at: null, estado: "Borrador", fecha_emision: POST,
      evaluacion_fiscal: { estado: "confirmado" }, facturapi_id: "PENDING:intento",
    }, true);
    expect(flags).toMatchObject({
      esBorrador: false, puedeEditarBorrador: false, puedeEliminarBorrador: false, puedeTimbrarDesdeSistema: false,
    });
  });

  it("Timbrada + Vencida + canEdit → puede cancelar y sustituir CFDI", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Vencida", uuid_fiscal: "UUID-1", fecha_emision: POST },
      true,
    );
    expect(r.puedeCancelarCfdi).toBe(true);
    expect(r.puedeSustituirCfdi).toBe(true);
  });

  it("Timbrada + Emitida + !canEdit → no puede cancelar/sustituir", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST },
      false,
    );
    expect(r.puedeCancelarCfdi).toBe(false);
    expect(r.puedeSustituirCfdi).toBe(false);
  });

  it("Cancelada → no puede cancelar de nuevo aunque esté timbrada", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Cancelada", uuid_fiscal: "UUID-1", fecha_emision: POST },
      true,
    );
    expect(r.puedeCancelarCfdi).toBe(false);
    expect(r.puedeSustituirCfdi).toBe(false);
  });

  it("Con sustituta viva → puede cancelar la original (flujo SAT motivo 01) pero NO sustituirla dos veces", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, sustituida_por: "otra-id", sustituida_por_ref: { estado: "Emitida" } },
      true,
    );
    expect(r.puedeCancelarCfdi).toBe(true);
    expect(r.puedeSustituirCfdi).toBe(false);
  });

  it.each(["pending", "verifying"])(
    "En trámite de cancelación (cancellation_status=%s) → NO puede cancelar ni sustituir CFDI",
    (cancellation_status) => {
      const r = deriveFacturaFlags(
        { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, cancellation_status },
        true,
      );
      expect(r.puedeCancelarCfdi).toBe(false);
      expect(r.puedeSustituirCfdi).toBe(false);
    },
  );

  it("Timbrada vigente sin trámite de cancelación → puede sustituir CFDI", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, cancellation_status: "none" },
      true,
    );
    expect(r.puedeSustituirCfdi).toBe(true);
  });

  it("Sustituta previa Cancelada → la original vuelve a estar disponible", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, sustituida_por: "otra-id", sustituida_por_ref: { estado: "Cancelada" } },
      true,
    );
    expect(r.puedeCancelarCfdi).toBe(true);
    expect(r.puedeSustituirCfdi).toBe(true);
  });

  it("Sustituta previa Sustituida → la original vuelve a estar disponible", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, sustituida_por: "otra-id", sustituida_por_ref: { estado: "Sustituida" } },
      true,
    );
    expect(r.puedeCancelarCfdi).toBe(true);
    expect(r.puedeSustituirCfdi).toBe(true);
  });




  it("Borrador sin canEdit → sólo lectura", () => {
    const r = deriveFacturaFlags({ deleted_at: null, estado: "Borrador", facturapi_id: null, fecha_emision: POST }, false);
    expect(r.esBorrador).toBe(true);
    expect(r.puedeEditarBorrador).toBe(false);
    expect(r.puedeEliminarBorrador).toBe(false);
  });

  it("Borrador con facturapi_id → ya no es borrador editable", () => {
    const r = deriveFacturaFlags({ deleted_at: null, estado: "Borrador", facturapi_id: "abc", fecha_emision: POST }, true);
    expect(r.esBorrador).toBe(false);
    expect(r.puedeEliminarBorrador).toBe(false);
  });

  it("Timbrada → sinTimbrar y puedeTimbrarDesdeSistema en false", () => {
    const r = deriveFacturaFlags({ deleted_at: null, estado: "Timbrada", uuid_fiscal: "UUID-1", fecha_emision: POST }, true);
    expect(r.sinTimbrar).toBe(false);
    expect(r.esBorrador).toBe(false);
    expect(r.puedeTimbrarDesdeSistema).toBe(false);
  });

  it("Factura sin timbrar pero emitida antes del corte → puedeTimbrarDesdeSistema false", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", facturapi_id: null, uuid_fiscal: null, fecha_emision: PRE },
      true,
    );
    expect(r.sinTimbrar).toBe(true);
    expect(r.puedeTimbrarDesdeSistema).toBe(false);
  });

  it("Factura sin fecha_emision → puedeTimbrarDesdeSistema false (fail-closed)", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", facturapi_id: null, uuid_fiscal: null, fecha_emision: null },
      true,
    );
    expect(r.puedeTimbrarDesdeSistema).toBe(false);
  });



  it("Legacy: Emitida sin uuid_fiscal + saldo → puedeRegistrarPago true, no cancelable", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Emitida", uuid_fiscal: null, fecha_emision: PRE },
      true,
      { saldo: 500 },
    );
    expect(r.puedeRegistrarPago).toBe(true);
    expect(r.puedeCancelarCfdi).toBe(false);
    expect(r.puedeSustituirCfdi).toBe(false);
    expect(r.puedeTimbrarDesdeSistema).toBe(false);
  });

  it("Vencida con saldo → puedeRegistrarPago true (v13.547.0)", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Vencida", uuid_fiscal: "UUID-1", fecha_emision: POST },
      true,
      { saldo: 638 },
    );
    expect(r.puedeRegistrarPago).toBe(true);
  });

  it("Parcialmente pagada con saldo → puedeRegistrarPago true", () => {
    const r = deriveFacturaFlags(
      { deleted_at: null, estado: "Parcialmente pagada", uuid_fiscal: "UUID-1", fecha_emision: POST },
      true,
      { saldo: 100 },
    );
    expect(r.puedeRegistrarPago).toBe(true);
  });

  it.each(["pending", "verifying"])(
    "cancellation_status=%s bloquea registrar pago (v13.592.0)",
    (cancellation_status) => {
      const r = deriveFacturaFlags(
        { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, cancellation_status },
        true,
        { saldo: 500 },
      );
      expect(r.puedeRegistrarPago).toBe(false);
    },
  );

  it.each(["none", "rejected", null])(
    "cancellation_status=%s sigue permitiendo registrar pago",
    (cancellation_status) => {
      const r = deriveFacturaFlags(
        { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, cancellation_status },
        true,
        { saldo: 500 },
      );
      expect(r.puedeRegistrarPago).toBe(true);
    },
  );

  it.each(["pending", "verifying"])(
    "cancellation_status=%s bloquea refacturar receptor (Ola 14 · R5FE-01)",
    (cancellation_status) => {
      const r = deriveFacturaFlags(
        { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, cancellation_status },
        true,
      );
      expect(r.puedeRefacturarReceptor).toBe(false);
    },
  );

  it.each(["none", "rejected", null])(
    "cancellation_status=%s sigue permitiendo refacturar receptor",
    (cancellation_status) => {
      const r = deriveFacturaFlags(
        { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST, cancellation_status },
        true,
      );
      expect(r.puedeRefacturarReceptor).toBe(true);
    },
  );

  it.each(["Cancelada", "Sustituida", "Borrador", "Pagada", "Por timbrar"])(
    "estado %s nunca habilita registrar pago",
    (estado) => {
      const r = deriveFacturaFlags(
        { deleted_at: null, estado, uuid_fiscal: "UUID-1", fecha_emision: POST },
        true,
        { saldo: 500 },
      );
      expect(r.puedeRegistrarPago).toBe(false);
    },
  );
});


describe("esCreadaConCapacidadTimbrado", () => {
  it("fecha nula → false", () => {
    expect(esCreadaConCapacidadTimbrado(null)).toBe(false);
    expect(esCreadaConCapacidadTimbrado(undefined)).toBe(false);
  });
  it("fecha antes del corte → false", () => {
    expect(esCreadaConCapacidadTimbrado(PRE)).toBe(false);
  });
  it("fecha después del corte → true", () => {
    expect(esCreadaConCapacidadTimbrado(POST)).toBe(true);
  });
  it("constante de corte apunta a 01/07/2026", () => {
    expect(FECHA_INICIO_TIMBRADO_SISTEMA.startsWith("2026-07-01")).toBe(true);
  });
});

describe("puedeRefacturarReceptor", () => {
  it.each(["Emitida", "Pagada", "Parcialmente pagada", "Vencida"])(
    "estado %s timbrado habilita refacturar",
    (estado) => {
      const r = deriveFacturaFlags({ deleted_at: null, estado, uuid_fiscal: "UUID-1", fecha_emision: POST }, true);
      expect(r.puedeRefacturarReceptor).toBe(true);
    },
  );

  it.each(["Cancelada", "Sustituida", "Borrador"])("estado %s bloquea refacturar", (estado) => {
    const r = deriveFacturaFlags({ deleted_at: null, estado, uuid_fiscal: "UUID-1", fecha_emision: POST }, true);
    expect(r.puedeRefacturarReceptor).toBe(false);
  });

  it("sin timbrar o sin permiso de edición bloquea refacturar", () => {
    expect(
      deriveFacturaFlags({ deleted_at: null, estado: "Pagada", uuid_fiscal: null, fecha_emision: POST }, true)
        .puedeRefacturarReceptor,
    ).toBe(false);
    expect(
      deriveFacturaFlags({ deleted_at: null, estado: "Pagada", uuid_fiscal: "UUID-1", fecha_emision: POST }, false)
        .puedeRefacturarReceptor,
    ).toBe(false);
  });

  it("con sustituta viva bloquea refacturar", () => {
    const r = deriveFacturaFlags(
      {
        deleted_at: null,
        estado: "Pagada",
        uuid_fiscal: "UUID-1",
        fecha_emision: POST,
        sustituida_por: "otra-id",
        sustituida_por_ref: { estado: "Emitida" },
      },
      true,
    );
    expect(r.puedeRefacturarReceptor).toBe(false);
  });
});

describe("fail-closed del saldo (hallazgo P1)", () => {
  const FACTURA = { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID-1", fecha_emision: POST };

  it("con saldo confiable permite registrar pago", () => {
    const r = deriveFacturaFlags(FACTURA, true, { saldo: 1000 }, true);
    expect(r.puedeRegistrarPago).toBe(true);
  });

  it("si falló la lectura de pagos o NC, no permite registrar pago", () => {
    const r = deriveFacturaFlags(FACTURA, true, { saldo: 1000, saldoError: true }, true);
    expect(r.puedeRegistrarPago).toBe(false);
  });
});


describe("sustitución y cobro conservan un único saldo", () => {
  const factura = { deleted_at: null, estado: "Emitida", uuid_fiscal: "UUID" };

  it.each(["Borrador", "Emitida", "Vencida", "Pagada", "Parcialmente pagada", null])(
    "impide cobrar la original con sustituta %s", estado => {
      const flags = deriveFacturaFlags({
        ...factura, sustituida_por: "sustituta", sustituida_por_ref: { estado },
      }, true, { saldo: 1160 });
      expect(flags.puedeRegistrarPago).toBe(false);
    },
  );

  it("permite cobrar tras la cancelación de la sustituta", () => {
    const flags = deriveFacturaFlags({
      ...factura, sustituida_por: "sustituta", sustituida_por_ref: { estado: "Cancelada" },
    }, true, { saldo: 1160 });
    expect(flags.puedeRegistrarPago).toBe(true);
  });

  it("un REP cancelado conserva el cobro para su reasignación explícita", () => {
    const flags = deriveFacturaFlags(factura, true, { saldo: 1160, pagosActivos: 0, pagosRegistrados: 1 });
    expect(flags.puedeSustituirCfdi).toBe(false);
    expect(flags.puedeRefacturarReceptor).toBe(true);
  });

  it("ante un cobro previo remite a refacturación aunque aún aparezca Emitida", () => {
    const flags = deriveFacturaFlags(factura, true, { saldo: 580, pagosActivos: 1 });
    expect(flags.puedeSustituirCfdi).toBe(false);
    expect(flags.puedeRefacturarReceptor).toBe(true);
  });
});
