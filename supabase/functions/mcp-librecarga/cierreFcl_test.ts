import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { alertas } from "./alertas.ts";
import { lecturaProveedor } from "./campos.ts";

const id = "99a93a7a-ec54-4124-ac77-f0b893a4421a";
const filtros = { sinResponsableActivo: true, soloSinBloqueosCierre: true };

Deno.test("Los filtros de revisión funcionan juntos y rechazan valores ambiguos", () => {
  assertEquals(alertas.schema.parse(filtros), filtros);
  for (const extra of [{ responsable: id }, { sinResponsableActivo: "true" }, { soloSinBloqueosCierre: 1 },
    { usuario: id }, { organization_id: id }, { forzar: true }]) {
    assert(!alertas.schema.safeParse({ ...filtros, ...extra }).success);
  }
});

Deno.test("Una reapertura informa la fecha pendiente sin revelar datos financieros ni soportes", () => {
  const caja = { id, faltaDescarga: false, faltaDevolucion: true };
  const fila = {
    id, expediente: "ELLAB001", estado: "EIR", responsable: null, eta: null,
    diasSinSeguimiento: 1, motivos: ["reapertura", "cierre"], faltantes: 0, documentos: [],
    demorasPendientes: 0, bloqueos: ["contenedores_fechas_completas"],
    fechasContenedor: [{ ...caja, archivo: "privado" }], monto: "privado", notas: "privado",
  };
  const r = alertas.salida({
    corte: "2026-10-18", zonaHoraria: "America/Mexico_City", total: 1, siguienteCursor: null,
    resumen: { expedientes: 1, alertas: 2, activos: 1 }, filas: [fila],
  }, "https://example.test");
  assert(!JSON.stringify(r).includes("privado"));
  assertEquals((r.filas as Record<string, unknown>[])[0].fechasContenedor, [caja]);
});

Deno.test("El expediente conserva el origen de cada partida aun cuando falte el movimiento", () => {
  const pagos = [
    { ajuste: false, anticipoAplicado: true, movimiento: null },
    { ajuste: true, anticipoAplicado: false, movimiento: null },
    { ajuste: false, anticipoAplicado: false, movimiento: null },
  ];
  const result = lecturaProveedor("lc_expediente_factura_proveedor", {
    pagos: pagos.map(p => ({ ...p, notas: "privado" })),
  });
  assertEquals(result, { costos: [], pagos });
  const contenedor = { id, fechaDescarga: "2026-06-01", fechaDevolucion: null };
  const detalle: Record<string, unknown> | undefined = lecturaProveedor("lc_consultar_embarque", {
    fechasFclAplican: true, contenedores: [{ ...contenedor, archivo: "privado" }],
  });
  assertEquals(detalle, { fechasFclAplican: true, contenedores: [contenedor], costos: [], facturas: [], entrantes: [] });
});
