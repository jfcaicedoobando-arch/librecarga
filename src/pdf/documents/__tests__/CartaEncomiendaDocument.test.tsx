import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CartaEncomiendaDocument } from "../CartaEncomiendaDocument";

const variables = {
  fechaEmision: "31 de diciembre de 2026", agenteAduanal: "AGENTE DE PRUEBA", patente: "0012",
  buque: "BUQUE PRUEBA", viaje: "116E", blMaster: "BL-PRUEBA", contenedores: "ABCD0000000",
  puertoCarga: "SHANGHÁI", puertoDestino: "MANZANILLO", eta: "22 de enero de 2027",
  correoEjecutivo: "prueba@example.invalid",
};

describe("Carta encomienda por naviera", () => {
  it.each([
    ["ONE", "ONE OCEAN NETWORK EXPRESS"],
    ["CMA_CGM", "CMA CGM MEXICO"],
    ["WAN_HAI", "WAN HAI LINES"],
    ["COSCO", "COSCO SHIPPING LINES"],
  ] as const)("incluye los datos del embarque, el membrete y la firma en %s", (naviera, nombre) => {
    const { getByTestId, getAllByTestId } = render(
      <CartaEncomiendaDocument naviera={naviera} variables={variables} hojaMembretada="hoja" firma="firma" />,
    );
    const pagina = getByTestId("pdf-page");
    expect(getAllByTestId("pdf-image")).toHaveLength(2);
    for (const valor of [nombre, variables.agenteAduanal, variables.patente, variables.blMaster,
      variables.contenedores, variables.buque, variables.viaje]) {
      expect(pagina).toHaveTextContent(valor);
    }
    expect(pagina.textContent?.includes(variables.correoEjecutivo)).toBe(naviera === "WAN_HAI");
  });
});
