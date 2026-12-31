import type { ReactNode } from "react";
import { StyleSheet } from "@react-pdf/renderer";
import type { NavieraCarta, VariablesCarta } from "@/features/embarques/domain/cartaEncomienda";
import { COLORS, FONTS } from "../theme/tokens";

export type Cuerpo = (p: { v: VariablesCarta; firma: string }) => ReactNode;

export interface CartaEncomiendaProps {
  naviera: NavieraCarta;
  variables: VariablesCarta;
  /** Imágenes como data URL (se leen del almacenamiento privado). */
  hojaMembretada: string;
  firma: string;
}

export const cartaStyles = StyleSheet.create({
  page: {
    paddingTop: 128, paddingBottom: 84, paddingHorizontal: 64,
    fontFamily: FONTS.regular, fontSize: 10, lineHeight: 1.4, color: COLORS.cartaInk,
  },
  fondo: { position: "absolute", top: 0, left: 0, width: 612, height: 792 },
  p: { marginBottom: 9, textAlign: "justify" },
  pegado: { marginBottom: 0 },
  linea: { marginBottom: 1 },
  b: { fontFamily: FONTS.bold },
  titulo: { fontFamily: FONTS.bold, fontSize: 12, textAlign: "center", marginVertical: 12 },
  derecha: { textAlign: "right", marginBottom: 6 },
  bloque: { marginBottom: 10 },
  firma: { width: 118, height: 97, objectFit: "contain" },
  firmaCentro: { alignItems: "center", marginTop: 6 },
});

/** Sin cortes de palabra: nombres, BL y contenedores deben leerse completos. */
export const sinGuion = (palabra: string) => [palabra];
