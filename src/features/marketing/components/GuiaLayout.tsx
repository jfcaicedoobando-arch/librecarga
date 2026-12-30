import type { ReactElement, ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { LandingNav } from "./sections/LandingNav";
import { LandingFooter } from "./sections/LandingFooter";
import { MarketingPrimaryCta } from "./MarketingPrimaryCta";

interface GuiaProps {
  nombre: string;
  categoria: ReactNode;
  titulo: string;
  introduccion: ReactNode;
  lectura: string;
  secciones?: readonly { id: string; titulo: string }[];
  children: ReactNode;
}

export function GuiaLayout({ nombre, categoria, titulo, introduccion, lectura, secciones, children }: GuiaProps) {
  return (
    <div className="landing-scope min-h-dvh bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-body-sm focus:font-medium focus:text-foreground focus:shadow-raised focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido principal
      </a>
      <LandingNav />

      <main id="main" tabIndex={-1} className="focus:outline-hidden">
        <header className="border-b border-border bg-muted/30 py-16 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <nav aria-label="Migas de pan" className="mb-4 text-body text-muted-foreground">
              <Link to={ROUTES.LANDING} className="hover:text-foreground">Inicio</Link>
              <span className="mx-2">/</span>
              <span>Recursos</span>
              <span className="mx-2">/</span>
              <span className="text-foreground">{nombre}</span>
            </nav>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-accent/10 px-3 py-1 text-body font-medium text-accent">
              {categoria}
            </p>
            <h1 className="text-balance text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
              {titulo}
            </h1>
            <p className="mt-4 text-section font-normal leading-relaxed text-muted-foreground">
              {introduccion}
            </p>
            <p className="mt-3 text-body text-muted-foreground">
              {lectura}
            </p>
          </div>
        </header>

        {secciones && (
          <section aria-labelledby="indice" className="border-b border-border bg-background py-10">
            <div className="mx-auto max-w-3xl px-4 sm:px-6">
              <h2 id="indice" className="mb-4 text-body font-semibold uppercase tracking-wider text-accent">
                Contenido de esta guía
              </h2>
              <ol className="grid gap-2 sm:grid-cols-2">
                {secciones.map((s, i) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="flex gap-2 text-body text-muted-foreground hover:text-foreground"
                    >
                      <span className="font-mono text-label text-accent">{String(i + 1).padStart(2, "0")}</span>
                      {s.titulo}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}

        <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6 sm:py-20">
          {children}
        </article>
      </main>
      <LandingFooter />
    </div>
  );
}

export function CierreGuia({ titulo, enlace, children }: { titulo: string; enlace?: ReactElement; children: ReactNode }) {
  return (
    <aside className="mt-16 rounded-2xl border border-border bg-muted/40 p-8 text-center">
      <h2 className="text-display tracking-tight">{titulo}</h2>
      <p className="mt-3 text-muted-foreground">{children}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <MarketingPrimaryCta size="lg" />
        <Button asChild size="lg" variant="outline">
          {enlace ?? <Link to={ROUTES.LANDING}>Ver la plataforma</Link>}
        </Button>
      </div>
    </aside>
  );
}
