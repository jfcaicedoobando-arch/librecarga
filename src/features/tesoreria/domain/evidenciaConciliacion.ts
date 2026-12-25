import type { Candidato, MovimientoBBVA } from "./conciliacionTypes";

type Extracto = Pick<MovimientoBBVA, "referencia" | "concepto">;

function palabras(valor: string) {
  return (valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

export function referenciaUtil(valor: string) {
  const ref = palabras(valor).replaceAll(" ", "");
  return ref.length >= 4 && !/^(0+|PAGO|SPEI|TRASPASO|TRANSFERENCIA|SINREFERENCIA|DEPOSITO)$/.test(ref);
}

export function evidenciaConciliacion(mov: Extracto, pago: Candidato) {
  const concepto = " " + palabras(mov.concepto) + " ";
  const tercero = palabras(pago.contraparte).replace(/ (?:S A|SA|S DE RL)(?: DE (?:C V|CV))?$/, "");
  const nombre = tercero.length >= 4 && concepto.includes(" " + tercero + " ");
  const ref = palabras(pago.referencia);
  const banco = palabras(mov.referencia);
  const referencia = !referenciaUtil(ref) ? "Sin referencia comprobable"
    : banco === ref ? "Referencia coincidente"
      : referenciaUtil(banco) ? "Referencia distinta"
        : concepto.includes(" " + ref + " ") ? "Referencia en concepto" : "Sin referencia comprobable";
  const prioridad = (referencia === "Referencia coincidente" ? 4 :
    referencia === "Referencia en concepto" ? 2 : referencia === "Referencia distinta" ? -2 : 0) + Number(nombre);
  return { referencia, nombre, prioridad };
}

// Solo orden de lectura. Nunca reduce la lista para decidir un vínculo automático.
export function ordenarPorEvidencia(mov: Extracto, candidatos: Candidato[]) {
  return candidatos.sort((a, b) => a.delta_monto - b.delta_monto ||
    evidenciaConciliacion(mov, b).prioridad - evidenciaConciliacion(mov, a).prioridad ||
    a.delta_dias - b.delta_dias);
}
