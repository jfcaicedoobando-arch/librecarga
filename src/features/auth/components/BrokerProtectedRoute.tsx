/**
 * Guard del Portal de Brokers. Sólo permite el rol `broker`.
 */
import { useState } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "@/lib/contexts/AuthContext";
import { RouteLoadingSkeleton } from "@/components/ui/RouteLoadingSkeleton";
import { ErrorState } from "@/components/shared/states/ErrorState";

export function BrokerProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, role, loading, profileError, refreshProfile } = useAuth();
  const location = useLocation();
  const [retrying, setRetrying] = useState(false);

  if (loading) return <RouteLoadingSkeleton />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (profileError) {
    const handleRetry = () => {
      if (retrying) return;
      setRetrying(true);
      void refreshProfile().finally(() => setRetrying(false));
    };
    return (
      <main className="min-h-dvh flex items-center justify-center p-4 bg-background">
        <ErrorState
          title="No pudimos verificar tus permisos"
          description="Revisa tu conexión e intenta de nuevo."
          onRetry={handleRetry}
          retryLabel={retrying ? "Verificando…" : "Reintentar"}
          className="max-w-md w-full"
        />
      </main>
    );
  }
  if (role !== "broker") return <Navigate to="/" replace />;
  return <>{children}</>;
}
