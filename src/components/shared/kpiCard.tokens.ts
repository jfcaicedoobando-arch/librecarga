import type { KpiTone } from "@/lib/ui/kpiTones";

export type KpiVariant =
  | "default"
  | "success"
  | "warning"
  | "info"
  | "destructive"
  | "accent"
  | "secondary";

export type KpiIconVariant = "inline" | "chip";
export type KpiDeltaVariant = "positive" | "negative" | "neutral";

export const kpiVariantStyles: Record<KpiVariant, string> = {
  default: "",
  success: "border-success/30 bg-success/5",
  warning: "border-warning/30 bg-warning/5",
  info: "border-info/30 bg-info/5",
  destructive: "border-destructive/30 bg-destructive/5",
  accent: "",
  secondary: "",
};

export const kpiIconStyles: Record<KpiVariant, string> = {
  default: "text-muted-foreground",
  success: "text-success",
  warning: "text-warning",
  info: "text-info",
  destructive: "text-destructive",
  accent: "text-kpi-accent",
  secondary: "text-muted-foreground",
};

export const kpiVariantToTone: Record<KpiVariant, KpiTone> = {
  default: "secondary",
  success: "success",
  warning: "warning",
  info: "info",
  destructive: "danger",
  accent: "accent",
  secondary: "secondary",
};

/** Tipografía fluida unificada para cifras KPI adyacentes sobre una misma línea base. */
export function kpiValueSize(_valueStr: string, _iconVariant: KpiIconVariant) {
  return "text-kpi";
}

export function kpiDeltaClass(deltaVariant: KpiDeltaVariant) {
  if (deltaVariant === "positive") return "text-success";
  if (deltaVariant === "negative") return "text-destructive";
  return "text-muted-foreground";
}
