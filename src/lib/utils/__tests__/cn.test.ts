import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils/cn";

/**
 * Regresión V-01 (auditoría visual 2026-08-21): las utilidades de la escala
 * tipográfica propia no deben borrar el color de texto de la variante.
 */
describe("cn — escala tipográfica vs color de texto", () => {
  const sizes = [
    "text-display",
    "text-kpi",
    "text-2xs",
    "text-3xs",
    "text-label",
    "text-section",
    "text-subsection",
    "text-card-title",
    "text-table-head",
    "text-body",
    "text-body-sm",
    "text-overline",
  ];

  it.each(sizes)("conserva el color junto a %s", (size) => {
    const result = cn("text-primary-foreground", size);
    expect(result).toContain("text-primary-foreground");
    expect(result).toContain(size);
  });

  it("sigue colapsando dos tamaños de fuente en el último", () => {
    expect(cn("text-body", "text-body-sm")).toBe("text-body-sm");
  });

  it("cn sigue colapsando dos colores de texto en el último", () => {
    expect(cn("text-muted-foreground", "text-destructive")).toBe("text-destructive");
  });

  it("cn conserva color de variante junto a text-overline y colapsa tamaños con text-overline", () => {
    expect(cn("text-destructive-foreground", "text-overline")).toBe("text-destructive-foreground text-overline");
    expect(cn("text-overline", "text-primary")).toBe("text-overline text-primary");
    expect(cn("text-body", "text-overline")).toBe("text-overline");
  });

  it("cn resuelve conflictos de shadow-* propios sin borrar colores de sombra", () => {
    expect(cn("shadow-card", "shadow-raised")).toBe("shadow-raised");
    expect(cn("shadow-overlay", "shadow-none")).toBe("shadow-none");
    expect(cn("shadow-card", "shadow-black/10")).toBe("shadow-card shadow-black/10");
  });

  it("cn resuelve conflictos de z-* propios con los utilitarios nativos", () => {
    expect(cn("z-50", "z-sentry")).toBe("z-sentry");
    expect(cn("z-overlay", "z-toast")).toBe("z-toast");
    expect(cn("z-header", "z-sticky")).toBe("z-sticky");
  });
});
