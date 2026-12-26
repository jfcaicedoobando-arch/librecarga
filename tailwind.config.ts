import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    extend: {
      // short: remains a max-height:800px variant in src/tailwind-compat.css.
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "Liberation Mono", "Courier New", "monospace"],
        // Stack defensivo para emoji nativo en todos los SO (v13.139.18).
        emoji: [
          "Apple Color Emoji",
          "Segoe UI Emoji",
          "Segoe UI Symbol",
          "Noto Color Emoji",
          "EmojiOne Color",
          "Android Emoji",
          "sans-serif",
        ],
      },
      fontSize: {
        display: ["clamp(1.375rem, 1.15rem + 0.9vw, 1.75rem)", { lineHeight: "1.2", fontWeight: "700" }],
        kpi: ["clamp(1.125rem, 0.95rem + 0.8vw, 1.5rem)", { lineHeight: "1.2", fontWeight: "600" }],
        "2xs": ["0.625rem", { lineHeight: "0.875rem" }],
        "3xs": ["0.5625rem", { lineHeight: "0.75rem" }],
        label: ["0.75rem", { lineHeight: "1rem" }],
        // Contrato tipográfico único del ERP (Ola 10).
        section: ["1rem", { lineHeight: "1.4", fontWeight: "600" }],
        subsection: ["0.875rem", { lineHeight: "1.35", fontWeight: "600" }],
        "card-title": ["1rem", { lineHeight: "1.4", fontWeight: "600" }],
        "table-head": ["0.75rem", { lineHeight: "1rem", fontWeight: "600" }],
        body: ["0.875rem", { lineHeight: "1.5" }],
        "body-sm": ["0.8125rem", { lineHeight: "1.25rem" }],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        scrim: "hsl(var(--scrim))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        selection: {
          DEFAULT: "hsl(var(--selection-surface))",
          foreground: "hsl(var(--selection-surface-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        "brand-surface": "hsl(var(--brand-surface))",
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
        },
        kpi: {
          info:      { DEFAULT: "hsl(var(--kpi-info))",      soft: "hsl(var(--kpi-info-soft))" },
          success:   { DEFAULT: "hsl(var(--kpi-success))",   soft: "hsl(var(--kpi-success-soft))" },
          accent:    { DEFAULT: "hsl(var(--kpi-accent))",    soft: "hsl(var(--kpi-accent-soft))" },
          warning:   { DEFAULT: "hsl(var(--kpi-warning))",   soft: "hsl(var(--kpi-warning-soft))" },
          secondary: { DEFAULT: "hsl(var(--kpi-secondary))", soft: "hsl(var(--kpi-secondary-soft))" },
          danger:    { DEFAULT: "hsl(var(--kpi-danger))",    soft: "hsl(var(--kpi-danger-soft))" },
        },
        state: {
          llegada: "hsl(var(--state-llegada))",
          "en-proceso": "hsl(var(--state-en-proceso))",
          cerrado: "hsl(var(--state-cerrado))",
          arribo:    { DEFAULT: "hsl(var(--state-arribo))",    soft: "hsl(var(--state-arribo-soft))" },
          aduana:    { DEFAULT: "hsl(var(--state-aduana))",    soft: "hsl(var(--state-aduana-soft))" },
          eir:       { DEFAULT: "hsl(var(--state-eir))",       soft: "hsl(var(--state-eir-soft))" },
          operacion: { DEFAULT: "hsl(var(--state-operacion))", soft: "hsl(var(--state-operacion-soft))" },
        },
        mode: {
          aereo:      { DEFAULT: "hsl(var(--mode-aereo))",      soft: "hsl(var(--mode-aereo-soft))" },
          multimodal: { DEFAULT: "hsl(var(--mode-multimodal))", soft: "hsl(var(--mode-multimodal-soft))" },
        },
        aging: {
          1: "hsl(var(--aging-1))",
          2: "hsl(var(--aging-2))",
          3: "hsl(var(--aging-3))",
          4: "hsl(var(--aging-4))",
          5: "hsl(var(--aging-5))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "var(--radius-sm)",
        xl: "var(--radius-lg)",
      },
      boxShadow: {
        card: "var(--shadow-card)",
        raised: "var(--shadow-raised)",
        overlay: "var(--shadow-overlay)",
        "sticky-top": "var(--shadow-sticky-top)",
      },
      // UX-24 — Escala semántica de z-index: sticky(5) < header(40) < overlay(50) < toast(60) < sentry(70).
      zIndex: {
        sticky: "5",
        header: "40",
        overlay: "50",
        toast: "60",
        sentry: "70",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
