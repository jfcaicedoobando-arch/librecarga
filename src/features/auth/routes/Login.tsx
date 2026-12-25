import { useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Seo } from "@/components/shared/Seo";
import { AuthCard } from "@/features/auth/components/AuthCard";
import { ForgotPasswordDialog } from "@/features/auth/components/ForgotPasswordDialog";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { SignupForm } from "@/features/auth/components/SignupForm";
import { LEGAL_CONTENT_APPROVED } from "@/features/legal";

type TabKey = "login" | "signup";

/**
 * Ola 3 · O3.13 — login contextual por audiencia. El subtítulo se muestra
 * cuando la ruta trae `?audiencia=…` (redirección directa de /portal/login o
 * del guard `PortalProtectedRoute`/`AgenteProtectedRoute` con deep-link).
 * El nombre de la org no está disponible sin sesión; si llega a estarlo,
 * se puede componer "Portal de clientes — {Org}" aquí.
 */
const SUBTITULOS_AUDIENCIA: Record<string, string> = {
  cliente: "Portal de clientes",
  agente: "Portal de agentes",
  broker: "Portal de brokers",
};

export default function Login() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { state } = useLocation();
  const tab: TabKey = LEGAL_CONTENT_APPROVED && searchParams.get("tab") === "signup" ? "signup" : "login";
  const [forgotOpen, setForgotOpen] = useState(searchParams.get("recuperar") === "1");
  const [lastEmail, setLastEmail] = useState("");
  const subtituloAudiencia = SUBTITULOS_AUDIENCIA[searchParams.get("audiencia") ?? ""];

  const handleTabChange = (value: string) => {
    const next = (value === "signup" ? "signup" : "login") as TabKey;
    const params = new URLSearchParams(searchParams);
    if (next === "signup") params.set("tab", "signup");
    else params.delete("tab");
    setSearchParams(params, { replace: true, state });
  };

  const cambiarRecuperacion = (open: boolean) => {
    setForgotOpen(open);
    if (!open && searchParams.has("recuperar")) {
      const params = new URLSearchParams(searchParams);
      params.delete("recuperar");
      setSearchParams(params, { replace: true, state });
    }
  };

  return (
    <>
      <Seo
        title="Iniciar sesión · Libre Carga"
        description="Accede a tu cuenta de Libre Carga: opera embarques, cotizaciones y clientes desde un solo lugar."
        canonical="https://librecarga.com/login"
        ogTitle="Iniciar sesión · Libre Carga"
        ogDescription="Accede a tu cuenta de Libre Carga para gestionar tus embarques."
        ogUrl="https://librecarga.com/login"
      />
      <AuthCard title="Iniciar sesión en Libre Carga">
        {/* Ola 3 · O3.13 — login contextual: /portal/login llega con
            ?audiencia=cliente y los guards (PortalProtectedRoute /
            AgenteProtectedRoute) redirigen con la audiencia de su portal.
            La ruta destino se conserva vía location.state.from (LoginForm). */}
        {subtituloAudiencia ? (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-center text-body-sm text-muted-foreground space-y-0.5">
              <p className="font-semibold text-foreground">{subtituloAudiencia}</p>
              <p>¿Te invitaron? Abre el enlace recibido para activar tu acceso.</p>
            </div>
            <LoginForm onForgotPassword={() => setForgotOpen(true)} onEmailChange={setLastEmail} />
          </div>
        ) : !LEGAL_CONTENT_APPROVED ? (
          <LoginForm onForgotPassword={() => setForgotOpen(true)} onEmailChange={setLastEmail} />
        ) : (
        <Tabs value={tab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="grid w-full grid-cols-2 mb-4 h-auto p-1">
            <TabsTrigger value="login" className="min-h-10 sm:min-h-8">Iniciar sesión</TabsTrigger>
            <TabsTrigger value="signup" className="min-h-10 sm:min-h-8">Crear agencia</TabsTrigger>
          </TabsList>

          <TabsContent value="login">
            <LoginForm onForgotPassword={() => setForgotOpen(true)} onEmailChange={setLastEmail} />
          </TabsContent>

          <TabsContent value="signup">
            <SignupForm />
          </TabsContent>
        </Tabs>
        )}
      </AuthCard>

      <ForgotPasswordDialog open={forgotOpen} onOpenChange={cambiarRecuperacion} defaultEmail={lastEmail} />
    </>
  );
}
