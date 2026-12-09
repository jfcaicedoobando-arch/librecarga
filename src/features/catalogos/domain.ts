/** API pura de identidad de contenedores, sin cargar selectores ni servicios. */
export {
  agruparTiposContenedorComerciales,
  dedupeTiposContenedor,
  idsEquivalentesDeTipo,
  resolverIdCanonicoTipo,
} from "./utils/tiposContenedorCanonico";
export type { TipoContenedorCanonico } from "./utils/tiposContenedorCanonico";
