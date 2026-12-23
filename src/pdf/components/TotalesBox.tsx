/**
 * Caja de totales unificada para todos los PDFs financieros.
 * Tarjeta a la derecha (55% ancho) con jerarquía clara:
 *   Subtotal → IVA → TOTAL (última fila con fondo corporativo).
 * Soporta multi-moneda (USD y/o MXN) en una sola caja con separador.
 */
import { View, Text } from "@react-pdf/renderer";
import { COLORS, FONTS, styles } from "../theme/styles";
import { formatCurrency } from "@/lib/formatters";

export interface TotalesMoneda {
  subtotal: number;
  iva: number;
  total: number;
  moneda: "USD" | "MXN";
  tasaIvaPct?: number;
  retIsr?: number;
  retIva?: number;
  provisional?: boolean;
}

function Retencion({ label, amount, moneda }: { label: string; amount?: number; moneda: string }) {
  if (amount == null) return null;
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, paddingHorizontal: 10 }}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text style={styles.totalAmount}>−{formatCurrency(amount, moneda)}</Text>
    </View>
  );
}

const textoOriginal = (texto: string) => texto;

interface Props {
  traducir?: (texto: string) => string;
  bloques: TotalesMoneda[];
  nota?: string;
  /** Use the full column when the caller already reserves the card's width. */
  fullWidth?: boolean;
}

function Bloque({ b, t }: { b: TotalesMoneda; t: (texto: string) => string }) {
  const showIva = b.iva > 0 || b.retIsr != null || b.retIva != null;
  return (
    <View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, paddingHorizontal: 10 }}>
        <Text style={styles.totalLabel}>{t("Subtotal")}</Text>
        <Text style={styles.totalAmount}>
          {formatCurrency(b.subtotal, b.moneda)}
        </Text>
      </View>
      {showIva ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, paddingHorizontal: 10, borderTopWidth: 0.5, borderTopColor: COLORS.border }}>
          <Text style={styles.totalLabel}>
            {t("IVA")}{b.tasaIvaPct != null ? ` (${b.tasaIvaPct}%)` : ""}
          </Text>
          <Text style={styles.totalAmount}>
            {formatCurrency(b.iva, b.moneda)}
          </Text>
        </View>
      ) : null}
      <Retencion label={t("ISR retenido")} amount={b.retIsr} moneda={b.moneda} />
      <Retencion label={t("IVA retenido")} amount={b.retIva} moneda={b.moneda} />
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, paddingHorizontal: 10, backgroundColor: COLORS.primary }}>
        <Text style={{ fontSize: 10, fontFamily: FONTS.bold, color: COLORS.primaryFg, letterSpacing: 0.5 }}>
          {t(b.provisional ? "Total provisional" : b.retIsr != null || b.retIva != null ? "Total neto" : "Total")}
        </Text>
        <Text style={{ fontSize: 12, fontFamily: FONTS.bold, color: COLORS.primaryFg }}>
          {formatCurrency(b.total, b.moneda)}
        </Text>
      </View>
    </View>
  );
}

export function TotalesBox({ bloques, nota, fullWidth = false, traducir: t = textoOriginal }: Props) {
  const validos = bloques.filter((b) => b.provisional || b.subtotal !== 0 || b.iva !== 0 || b.total !== 0);
  if (validos.length === 0) return null;
  return (
    <View style={{ marginTop: 10, flexDirection: "row", justifyContent: "flex-end" }} wrap={false}>
      <View style={{ width: fullWidth ? "100%" : "55%", borderWidth: 1, borderColor: COLORS.borderStrong, borderRadius: 6, overflow: "hidden" }}>
        {validos.map((b, i) => (
          <View key={b.moneda} style={i > 0 ? { borderTopWidth: 1, borderTopColor: COLORS.primary } : undefined}>
            <Bloque b={b} t={t} />
          </View>
        ))}
        {nota ? (
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, backgroundColor: COLORS.zebra }}>
            <Text style={{ fontSize: 7.5, color: COLORS.muted, fontStyle: "italic" }}>{nota}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
