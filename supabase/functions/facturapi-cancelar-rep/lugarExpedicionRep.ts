import type { DocumentoFacturapiIsr } from "../_shared/conciliarCfdiIsr.ts";
import { validarSustituto } from "../_shared/documentoSustituto.ts";
import { verificarLlaveCfdiOrigen } from "../_shared/perfilCfdiOrigen.ts";
import { atributo, seccion } from "../_shared/xmlConciliacionCfdi.ts";
import type { Propuesta } from "./pasosSustitucion.ts";

type Llave = Parameters<typeof verificarLlaveCfdiOrigen>[1];
type ConsultarPerfil = Parameters<typeof verificarLlaveCfdiOrigen>[2];

export interface CotejoLugarExpedicion {
  propuesta: Propuesta;
  claim: string;
  remoto: DocumentoFacturapiIsr;
  xml: string;
  sdk: Llave;
  /** Sólo para pruebas: sustituye la consulta al perfil del proveedor. */
  consultarPerfil?: ConsultarPerfil;
}

/**
 * El PAC timbra con el CP de expedición vigente del emisor, que puede diferir
 * del CP congelado en la propuesta (tomado del XML original). El CP nuevo sólo
 * se acepta si la misma llave lo confirma como domicilio actual del mismo emisor.
 * El resto del cotejo fiscal (validarSustituto) se aplica sin cambios.
 */
export async function conciliarLugarExpedicion(entrada: CotejoLugarExpedicion): Promise<{ uuid: string }> {
  const { propuesta, claim, remoto, xml, sdk } = entrada;
  const limpio = xml.replace(/<!--[\s\S]*?-->/g, "");
  const cp = atributo(seccion(limpio, "Comprobante").etiqueta, "LugarExpedicion");
  if (!cp || !/^\d{5}$/.test(cp)) throw new Error("lugar_expedicion");
  const { perfil } = propuesta.esperado;
  if (cp === perfil.emisor.cp) return { uuid: validarSustituto(propuesta, claim, remoto, xml) };

  const candidato = Object.freeze({ ...perfil, emisor: Object.freeze({ ...perfil.emisor, cp }) });
  if (!await verificarLlaveCfdiOrigen(candidato, sdk, entrada.consultarPerfil)) throw new Error("lugar_expedicion");
  const efimera: Propuesta = { ...propuesta, esperado: { ...propuesta.esperado, perfil: candidato } };
  return { uuid: validarSustituto(efimera, claim, remoto, xml) };
}
