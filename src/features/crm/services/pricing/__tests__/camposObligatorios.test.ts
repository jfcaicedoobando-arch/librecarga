import { describe, expect, it } from "vitest";
import { camposFaltantesSolicitud } from "../camposObligatorios";
import { camposFaltantesSolicitud as faltantesBorrador } from "../tiposPricing";

const completa = {
  solicitante_id: "u", fecha: "2026-11-05", cliente: "ACME", servicio: "Marítimo", submodalidad: "FCL", tipo_operacion: "Importación",
  incoterm: "FOB", sector_economico: "General", imo: false, commodity: "Llantas", tipo_carga: "40' HC", cantidad: 1,
  estibable: true, peso: "1000", unidad_medida: "kg", dimensiones: "1x1x1", origen: "China", pol: "CNSHA",
  destino: "México", pod: "MXZLO",
};

describe("camposFaltantesSolicitud", () => {
  it("permite almacenaje sin ruta ni Incoterm y mantiene los datos comunes de carga", () => {
    const almacen = { ...completa, servicio: "Almacenaje", submodalidad: null, tipo_carga: null,
      tipo_operacion: null, incoterm: null, origen: null, pol: null, destino: null, pod: null,
      almacenaje_fecha_ingreso: "2026-12-01", almacenaje_fecha_salida: "2026-12-03", almacenaje_cantidad: 1 };
    expect(faltantesBorrador(almacen)).toEqual([]);
    expect(camposFaltantesSolicitud(almacen)).toEqual([]);
    expect(camposFaltantesSolicitud({ ...almacen, dimensiones: null })).toEqual(["Dimensiones"]);
    expect(camposFaltantesSolicitud({ ...almacen, almacenaje_cantidad: 0 })).toEqual(["cantidad para almacenaje"]);
  });

  it("exige fechas y cantidad al agregar almacenaje a un transporte sin omitir la ruta", () => {
    const mixta = { ...completa, incluye_almacenaje: true };
    const faltantes = ["ingreso estimado al almacén", "salida estimada del almacén", "cantidad para almacenaje"];
    expect(faltantesBorrador(mixta)).toEqual(faltantes);
    expect(camposFaltantesSolicitud(mixta)).toEqual(faltantes);
    expect(camposFaltantesSolicitud({ ...mixta, pod: null })).toContain("Puerto de destino");
  });
  it("una solicitud completa no tiene faltantes aunque no traiga notas, delivery ni fecha tentativa", () => {
    expect(camposFaltantesSolicitud(completa)).toEqual([]);
  });
  it("IMO o Estibable en 'No' cuentan como capturados", () => {
    expect(camposFaltantesSolicitud({ ...completa, imo: false, estibable: false })).toEqual([]);
  });
  it("lista los obligatorios vacíos", () => {
    expect(camposFaltantesSolicitud({ ...completa, sector_economico: null, commodity: " " }))
      .toEqual(["Sector económico", "Mercancía"]);
  });
  it("hace opcionales Estibable y Dimensiones en FCL", () => {
    expect(camposFaltantesSolicitud({ ...completa, submodalidad: "FCL", estibable: null, dimensiones: null })).toEqual([]);
    expect(camposFaltantesSolicitud({ ...completa, submodalidad: "LCL", tipo_carga: null, volumen_cbm: 2, estibable: null, dimensiones: null }))
      .toEqual(["Estibable", "Dimensiones"]);
  });
});
