import { useLocation, Link } from "react-router";
import { useEffect } from "react";
import { Compass, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logger } from "@/lib/observability/logger";
import { Seo } from "@/components/shared/Seo";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    // Sentry JAVASCRIPT-REACT-5C: un 404 es navegación esperada (enlaces viejos,
    // rutas sólo-dev como /logo-preview). Se registra como `warn` (breadcrumb en
    // Sentry) para no crear issues de error por cada ruta inexistente.
    logger.warn("404: Ruta inexistente solicitada:", location.pathname);
  }, [location.pathname]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6 py-8">
      <Seo
        title="Página no encontrada · Libre Carga"
        description="La ruta solicitada no existe en Libre Carga. Vuelve al inicio para continuar."
        ogTitle="Página no encontrada · Libre Carga"
        ogDescription="La ruta solicitada no existe en Libre Carga."
      />
      <div className="text-center max-w-md w-full space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Compass className="h-8 w-8" aria-hidden="true" />
        </div>
        <p className="text-kpi text-muted-foreground tabular-nums">404</p>
        <h1 className="text-display text-foreground">Página no encontrada</h1>
        <p className="text-body text-muted-foreground">
          La ruta <span className="font-mono text-foreground/80 break-all">{location.pathname}</span> no existe o fue movida.
        </p>
        <Button asChild className="min-h-11 sm:min-h-10">
          <Link to="/">
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" /> Volver al inicio
          </Link>
        </Button>
      </div>
    </main>
  );
};

export default NotFound;
