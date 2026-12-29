import type { prepararSustitucion } from "../_shared/documentoSustituto.ts";
import { type consultarVigenciaRep, type VigenciaRep, vigenciaNoVerificable } from "../_shared/vigenciaRep.ts";

function avisoSat(v: VigenciaRep) {
  if (v.estado === "Pruebas") return "Este REP es de pruebas. No se consultó al SAT.";
  if (v.estado === "Cancelado" || v.estado === "No encontrado" || v.cancelabilidad === "No cancelable" ||
    v.estatusCancelacion === "En proceso") {
    return "Detén la sustitución y revisa el estado del REP con Contabilidad antes de autorizar.";
  }
  if (v.estado !== "Vigente" || !v.cancelabilidad || !v.consultadoEl) {
    return "Falta confirmar la vigencia y la posibilidad de cancelar el REP. Vuelve a consultar antes de autorizar.";
  }
  return null;
}

// El cálculo de la revisión permanece independiente de la consulta. Los RFC provienen del
// XML cotejado, no de los argumentos MCP ni del identificador de empresa del PAC.
export async function vigenciaParaVista(propuesta: ReturnType<typeof prepararSustitucion>, consultar: typeof consultarVigenciaRep) {
  const { original } = propuesta.vista;
  const { emisor, receptor, ambiente } = propuesta.esperado.perfil;
  let vigenciaSat = vigenciaNoVerificable(original);
  try {
    const respuesta = await consultar({ original, emisor: emisor.rfc, receptor: receptor.rfc, ambiente });
    if (respuesta.original.toUpperCase() === original) {
      const { estado, cancelabilidad, estatusCancelacion, consultadoEl } = respuesta;
      vigenciaSat = { original, fuente: "SAT", estado, cancelabilidad, estatusCancelacion, consultadoEl };
    }
  } catch {
    // La falta de respuesta no debe ocultar el cotejo del pago ni publicar errores del servicio.
  }
  return { vigenciaSat, avisoSat: avisoSat(vigenciaSat) };
}
