/**
 * Guía "Principales puertos marítimos de México" — página de contenido SEO
 * orientada a México. Captura búsqueda orgánica sobre puertos de México,
 * UN/LOCODE, rutas Asia–MX y servicios troncales.
 */
import { Link } from "react-router";
import { Seo } from "@/components/shared/Seo";
import { LandingNav } from "../components/sections/LandingNav";
import { LandingFooter } from "../components/sections/LandingFooter";
import { Button } from "@/components/ui/button";
import { Anchor } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { MarketingPrimaryCta } from "../components/MarketingPrimaryCta";
import {
  URL,
  SECCIONES,
  FAQ_JSONLD,
  ARTICLE_JSONLD,
  BREADCRUMB_JSONLD,
} from "./guiaPuertosMexico.data";
import { GuiaPuertosMexicoArticle } from "./GuiaPuertosMexicoArticle";

export default function GuiaPuertosMexico() {
  return (
    <div className="landing-scope min-h-dvh bg-background text-foreground">
      <Seo
        title="Principales puertos de México 2026: guía marítima"
        description="Guía 2026 de los 5 puertos más importantes de México: Manzanillo, Veracruz, Lázaro Cárdenas, Altamira y Ensenada. Códigos UN/LOCODE, rutas, navieras y tipo de carga."
        canonical={URL}
        ogTitle="Principales puertos marítimos de México: guía 2026"
        ogDescription="Los 5 puertos top de México con UN/LOCODE, rutas troncales, navieras presentes y tipo de carga."
        ogUrl={URL}
        ogType="article"
        ogImage="https://librecarga.com/og-image.jpg"
        jsonLd={[FAQ_JSONLD, ARTICLE_JSONLD, BREADCRUMB_JSONLD]}
      />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-body-sm focus:font-medium focus:text-foreground focus:shadow-raised focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido principal
      </a>
      <LandingNav />

      <main id="main" tabIndex={-1} className="focus:outline-hidden">
        {/* Hero */}
        <header className="border-b border-border bg-muted/30 py-16 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <nav aria-label="Migas de pan" className="mb-4 text-body text-muted-foreground">
              <Link to={ROUTES.LANDING} className="hover:text-foreground">Inicio</Link>
              <span className="mx-2">/</span>
              <span>Recursos</span>
              <span className="mx-2">/</span>
              <span className="text-foreground">Puertos de México</span>
            </nav>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-accent/10 px-3 py-1 text-body font-medium text-accent">
              <Anchor className="h-4 w-4" /> Guía marítima · México
            </p>
            <h1 className="text-balance text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
              Principales puertos marítimos de México: guía 2026
            </h1>
            <p className="mt-4 text-section font-normal leading-relaxed text-muted-foreground">
              Todo lo que un agente de carga, importador o exportador mexicano
              necesita saber sobre los <strong>5 puertos más importantes</strong>{" "}
              del país: Manzanillo, Veracruz, Lázaro Cárdenas, Altamira y
              Ensenada. UN/LOCODE, rutas troncales, navieras presentes y
              vocación de carga.
            </p>
            <p className="mt-3 text-body text-muted-foreground">
              Actualizado: 18 de junio de 2026 · Lectura: 7 min
            </p>
          </div>
        </header>

        {/* Índice */}
        <section aria-labelledby="indice" className="border-b border-border bg-background py-10">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 id="indice" className="mb-4 text-body font-semibold uppercase tracking-wider text-accent">
              Contenido de esta guía
            </h2>
            <ol className="grid gap-2 sm:grid-cols-2">
              {SECCIONES.map((s, i) => (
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

        {/* Cuerpo */}
        <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6 sm:py-20">
          <GuiaPuertosMexicoArticle />

          {/* CTA */}
          <aside className="mt-16 rounded-2xl border border-border bg-muted/40 p-8 text-center">
            <h2 className="text-display tracking-tight">
              Opera tus embarques marítimos desde un solo lugar
            </h2>
            <p className="mt-3 text-muted-foreground">
              Libre Carga incluye en su catálogo UN/LOCODE los principales
              puertos mexicanos y mundiales. Crea rutas, contenedores, BL Master
              y documentación operativa sin recapturar datos.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <MarketingPrimaryCta size="lg" />
              <Button asChild size="lg" variant="outline">
                <Link to={ROUTES.LANDING}>Ver la plataforma</Link>
              </Button>
            </div>
          </aside>
        </article>
      </main>

      <LandingFooter />
    </div>
  );
}
