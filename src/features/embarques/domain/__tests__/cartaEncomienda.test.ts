import { describe, expect, it } from "vitest";
import {
  aplicaCartaEncomienda,
  etaCarta,
  faltantesCartaEncomienda,
  fechaEmisionCarta,
  mensajeFaltantesCarta,
  nombreArchivoCarta,
  resolverNavieraCarta,
  variablesCartaEncomienda,
  type DatosCartaEncomienda,
} from "../cartaEncomienda";

const completo: DatosCartaEncomienda = {
  navieraCodigo: "COSU",
  navieraNombre: "COSCO Shipping Lines",
  agenteAduanal: "Manuel Lorenzo Hernandez Gutierrez",
  patente: "3750",
  buque: "cosco oceania",
  viaje: "116e",
  blMaster: "COSU6480752250",
  contenedores: ["cslu6045176", " ", "CSNU7874522"],
  puertoOrigen: "Qingdao",
  puertoDestino: "Manzanillo",
  eta: "2026-11-01",
  correoEjecutivo: "A.Ramirez@elogistixshipping.com",
};

describe("carta encomienda", () => {
  it("sólo aplica a importación marítima", () => {
    expect(aplicaCartaEncomienda("Marítimo", "Importación")).toBe(true);
    expect(aplicaCartaEncomienda("Marítimo", "Exportación")).toBe(false);
    expect(aplicaCartaEncomienda("Aéreo", "Importación")).toBe(false);
  });

  it("elige la plantilla por la naviera del catálogo y rechaza las demás", () => {
    expect(resolverNavieraCarta("ONEY", "Ocean Network Express (ONE)")).toBe("ONE");
    expect(resolverNavieraCarta("CMDU", "CMA CGM")).toBe("CMA_CGM");
    expect(resolverNavieraCarta("WHLC", "Wan Hai Lines")).toBe("WAN_HAI");
    expect(resolverNavieraCarta("COSU", "COSCO Shipping Lines")).toBe("COSCO");
    expect(resolverNavieraCarta("MAEU", "Maersk Line")).toBeNull();
    expect(resolverNavieraCarta(null, "Wan Hai Lines")).toBe("WAN_HAI");
    expect(resolverNavieraCarta(null, "Evergreen")).toBeNull();
  });

  it("da la fecha de emisión en el formato de cada naviera", () => {
    expect(fechaEmisionCarta("ONE", "2026-11-06")).toBe("06 Noviembre de 2026");
    expect(fechaEmisionCarta("WAN_HAI", "2026-10-30")).toBe("30 de Octubre 2026");
    expect(fechaEmisionCarta("COSCO", "2026-11-11")).toBe("11/11/2026");
    expect(fechaEmisionCarta("CMA_CGM", "2026-11-11")).toBe("");
  });

  it("da la ETA sólo para ONE y COSCO", () => {
    expect(etaCarta("ONE", "2026-11-07")).toBe("07 NOVIEMBRE 2026");
    expect(etaCarta("COSCO", "2026-11-01")).toBe("01 de Noviembre");
    expect(etaCarta("WAN_HAI", "2026-11-01")).toBe("");
  });

  it("no pide nada cuando el embarque está completo", () => {
    expect(faltantesCartaEncomienda("COSCO", completo)).toEqual([]);
  });

  it("exige los datos comunes a las cuatro navieras", () => {
    const vacio: DatosCartaEncomienda = {
      ...completo, agenteAduanal: null, patente: "", buque: " ", viaje: null,
      blMaster: null, contenedores: [""], puertoDestino: null,
    };
    expect(faltantesCartaEncomienda("CMA_CGM", vacio).map((f) => f.campo)).toEqual([
      "Agente Aduanal", "Número de Patente", "Puerto de destino", "# BL Master",
      "Buque", "Viaje", "Al menos un contenedor con número",
    ]);
  });

  it("pide puerto de origen y ETA en ONE y COSCO, y origen y correo en Wan Hai", () => {
    const sinExtras: DatosCartaEncomienda = { ...completo, puertoOrigen: null, eta: null, correoEjecutivo: "Alan" };
    expect(faltantesCartaEncomienda("ONE", sinExtras).map((f) => f.campo))
      .toEqual(["Puerto de origen", "ETA (Fecha Llegada Estimada)"]);
    expect(faltantesCartaEncomienda("COSCO", sinExtras).map((f) => f.campo))
      .toEqual(["Puerto de origen", "ETA (Fecha Llegada Estimada)"]);
    expect(faltantesCartaEncomienda("WAN_HAI", sinExtras).map((f) => f.campo))
      .toEqual(["Puerto de origen", "Correo del ejecutivo asignado"]);
    expect(faltantesCartaEncomienda("CMA_CGM", sinExtras)).toEqual([]);
  });

  it("lista los faltantes con su pestaña", () => {
    const faltantes = faltantesCartaEncomienda("COSCO", { ...completo, agenteAduanal: null, buque: null, viaje: null });
    expect(mensajeFaltantesCarta("COSCO", faltantes)).toBe(
      "Faltan los siguientes datos para generar la Carta Encomienda de COSCO: Agente Aduanal (Datos Generales), Buque y Viaje (Datos de Ruta).",
    );
  });

  it("arma las variables en mayúsculas y une los contenedores con coma", () => {
    expect(variablesCartaEncomienda("COSCO", completo, "2026-11-11")).toEqual({
      fechaEmision: "11/11/2026",
      agenteAduanal: "MANUEL LORENZO HERNANDEZ GUTIERREZ",
      patente: "3750",
      buque: "COSCO OCEANIA",
      viaje: "116E",
      blMaster: "COSU6480752250",
      contenedores: "CSLU6045176, CSNU7874522",
      puertoCarga: "QINGDAO",
      puertoDestino: "MANZANILLO",
      eta: "01 de Noviembre",
      correoEjecutivo: "a.ramirez@elogistixshipping.com",
    });
  });

  it("nombra el archivo con naviera y BL Master", () => {
    expect(nombreArchivoCarta("COSCO", "COSU6480752250")).toBe("CARTA_ENCOMIENDA_COSCO_COSU6480752250.pdf");
    expect(nombreArchivoCarta("WAN_HAI", " 034G601163  ")).toBe("CARTA_ENCOMIENDA_WAN_HAI_034G601163.pdf");
  });
});
