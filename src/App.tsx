import { Suspense, lazy } from "react";
import { Toaster } from "@/components/ui/sonner";
import { RouteToastCleanup } from "@/components/shared/RouteToastCleanup";
import { TooltipProvider } from "@/components/ui/tooltip";

import { BrowserRouter } from "react-router";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import RouteLoadingFallback from "./components/layout/RouteLoadingFallback";
import { RouteScrollReset } from "./components/layout/RouteScrollReset";
import { BreadcrumbProvider } from "./lib/contexts/BreadcrumbContext";
import { useAuth } from "./lib/contexts/AuthContext";

import { AppRoutes } from "./routes";
import { useRadixPointerEventsRescue } from "@/lib/ui/useRadixPointerEventsRescue";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { useSyncSentryErrorContext } from "@/lib/observability/hooks/useSyncSentryErrorContext";

const ErrorDetailsDialog = lazy(() =>
  import("@/components/ui/ErrorDetailsDialog").then((m) => ({
    default: m.ErrorDetailsDialog,
  })),
);

const DemoModeBanner = lazy(() =>
  import("@/features/marketing/components/DemoModeBanner").then((m) => ({
    default: m.DemoModeBanner,
  })),
);

const PrecargaRutasFrecuentes = lazy(() =>
  import("./routes/PrecargaRutasFrecuentes").then((m) => ({
    default: m.PrecargaRutasFrecuentes,
  })),
);

const AuthenticatedShellExtras = () => {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <Suspense fallback={null}>
      <PrecargaRutasFrecuentes />
      <DemoModeBanner />
    </Suspense>
  );
};

// 13.275.0 — Devtools de TanStack Query sólo en dev (lazy → 0 KB en prod).
// 13.823.71 — Los devtools leen `navigator.language` al evaluar su módulo y
// lanzan RangeError "Incorrect locale information provided" cuando el entorno
// expone un locale no estándar (p. ej. `en-US@posix`). Se omiten en ese caso:
// son una herramienta de desarrollo, no deben ensuciar la consola.
const localeValido = (): boolean => {
  try {
    new Intl.Locale(navigator.language || "en-US");
    return true;
  } catch {
    return false;
  }
};

const ReactQueryDevtools = import.meta.env.DEV && localeValido()
  ? lazy(() =>
      import("@tanstack/react-query-devtools").then((m) => ({
        default: m.ReactQueryDevtools,
      })),
    )
  : null;


const SentryErrorContextSync = () => {
  useSyncSentryErrorContext();
  return null;
};

const App = () => {
  useRadixPointerEventsRescue();
  return (
  // F2 (13.65.0): ErrorBoundary raíz — captura crashes en BrowserRouter,
  // providers (Tooltip/QueryClient/Nuqs) y rutas públicas (landing, login,
  // tracking-publico). El boundary interno de Layout sólo cubría el área
  // autenticada, dejando pantallas en blanco fuera de ella sin reporte.
  <ErrorBoundary>
    <TooltipProvider>
      <Toaster />
      <Suspense fallback={null}>
        <ErrorDetailsDialog />
      </Suspense>
      <BrowserRouter>
        <AuthenticatedShellExtras />
        <RouteToastCleanup />
        <RouteScrollReset />
        <NuqsAdapter>
          <BreadcrumbProvider>
            <SentryErrorContextSync />
            <Suspense fallback={<RouteLoadingFallback />}>
              <AppRoutes />
            </Suspense>
          </BreadcrumbProvider>
        </NuqsAdapter>
      </BrowserRouter>
    </TooltipProvider>
    {ReactQueryDevtools ? (
      <Suspense fallback={null}>
        <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-right" />
      </Suspense>
    ) : null}
  </ErrorBoundary>

  );
};

export default App;
