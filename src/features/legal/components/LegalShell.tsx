/**
 * `<LegalShell />` — marco visual común para las páginas legales públicas
 * (privacidad, términos, seguridad): header con marca + volver, y contenedor
 * de contenido con el mismo ancho y tipografía en las tres páginas.
 */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { ROUTES } from "@/constants/routes";

export interface LegalShellProps {
  /** Etiqueta corta sobre el título (por defecto "Legal"). */
  eyebrow?: string;
  title: string;
  /** Fecha de última actualización, ya formateada. Se omite si no aplica. */
  updatedAt?: string;
  /** Ruta a la que apunta el logo y "Volver" (por defecto landing). */
  backTo?: string;
  children: ReactNode;
}

export function LegalShell({
  eyebrow = "Legal",
  title,
  updatedAt,
  backTo = ROUTES.LANDING,
  children,
}: LegalShellProps) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#legal-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-body-sm focus:font-medium focus:text-foreground focus:shadow-raised focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido principal
      </a>
      <header className="border-b border-border bg-background/80 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Link to={backTo} aria-label="Libre Carga" className="rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"><BrandLockup variant="horizontal" size="sm" /></Link>
          <Link to={backTo} className="inline-flex items-center gap-1 text-body text-muted-foreground hover:text-foreground min-h-11 rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            <ArrowLeft className="size-4" /> Volver
          </Link>
        </div>
      </header>

      <main id="legal-main" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-12 sm:px-6 focus:outline-hidden">
        {/* O3.5: la micro-etiqueta en mayúsculas usa el token canónico
            text-overline; recomponerla a mano está prohibido y cuenta
            como deuda en el ratchet de O3.5. */}
        <p className="mb-2 text-overline">{eyebrow}</p>
        <h1 className="text-display">{title}</h1>
        {updatedAt ? <p className="mt-2 text-body text-muted-foreground">Última actualización: {updatedAt}</p> : null}
        {children}
      </main>
    </div>
  );
}
