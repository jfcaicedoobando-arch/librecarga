import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useAuth } from "@/lib/contexts/AuthContext";
import {
  subscribeToAuthChanges,
  getCurrentSession,
  updateUserPassword,
  signOutCurrentSession,
} from "@/features/auth/services";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle2, Eye, EyeOff, AlertCircle } from "lucide-react";
import { Seo } from "@/components/shared/Seo";
import { AuthCard } from "@/features/auth/components/AuthCard";
import { translateAuthError } from "@/lib/auth/translateAuthError";
import { PASSWORD_MIN, PASSWORD_MAX } from "@/lib/passwords/policy";
import { PasswordStrengthMeter } from "@/components/shared/PasswordStrengthMeter";
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton";
import {
  resetSchema,
  copyPantalla,
  resolverDestinoInvitacion,
  type ResetValues,
} from "./resetPasswordCopy";

export default function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { role, effectiveRole, loading: authLoading } = useAuth();
  // El enlace de invitación al portal (cliente/agente) llega aquí: la cuenta
  // existe pero aún no tiene contraseña, así que el copy y el destino cambian.
  const esInvitacion = searchParams.get("origen") === "invitacion";
  const [ready, setReady] = useState(false);
  const [validSession, setValidSession] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [destinoExito, setDestinoExito] = useState("/login");
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { register, watch, handleSubmit, formState: { errors, isSubmitting } } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "", password2: "" },
  });

  useEffect(() => {
    const sub = subscribeToAuthChanges((event) => {
      if (event === "PASSWORD_RECOVERY") setValidSession(true);
    });
    getCurrentSession()
      .then((session) => {
        if (session) setValidSession(true);
        setReady(true);
      })
      .catch((err: unknown) => {
        // EC-08: sin este catch la pantalla quedaba en spinner infinito
        // (setReady nunca corría) si getCurrentSession rechazaba.
        setError(translateAuthError(err instanceof Error ? err.message : null));
        setReady(true);
      });
    return () => {
      sub.unsubscribe();
      if (redirectTimerRef.current !== null) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const onSubmit = async (v: ResetValues) => {
    setError(null);
    try {
      await updateUserPassword(v.password);
      const destinoFinal = esInvitacion
        ? await resolverDestinoInvitacion(authLoading, effectiveRole ?? role)
        : "/login";
      if (!esInvitacion) {
        await signOutCurrentSession();
      }
      setDestinoExito(destinoFinal);
      setDone(true);
      if (redirectTimerRef.current !== null) clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = setTimeout(() => navigate(destinoFinal, { replace: true }), 2500);
    } catch (err) {
      setError(translateAuthError(err instanceof Error ? err.message : null));
    }
  };

  const copy = copyPantalla(esInvitacion);
  const tituloPantalla = copy.titulo;

  return (
    <>
      <Seo
        title={`${tituloPantalla} · Libre Carga`}
        description="Define una nueva contraseña para tu cuenta de Libre Carga, la plataforma de agentes de carga en México. Acceso seguro a embarques, cotizaciones y clientes."
        canonical="https://librecarga.com/reset-password"
        ogTitle="Restablecer contraseña · Libre Carga"
        ogDescription="Crea una nueva contraseña para recuperar el acceso seguro a tu cuenta de Libre Carga."
        ogUrl="https://librecarga.com/reset-password"
      />
      <AuthCard title={tituloPantalla} maxWidth="sm">
          {!ready ? (
            <SkeletonGroup loadingLabel="Verificando enlace" className="space-y-4 py-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </SkeletonGroup>
          ) : done ? (
            <div role="status" className="space-y-3 py-4 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-accent" aria-hidden="true" />
              <p className="text-body font-medium text-foreground">{copy.exito}</p>
              <p className="text-label text-muted-foreground">{copy.exitoDetalle}</p>
              <Button asChild className="w-full min-h-11 sm:min-h-10">
                <Link to={destinoExito} replace>
                  {esInvitacion ? "Ir a mi portal" : "Ir a iniciar sesión"}
                </Link>
              </Button>
            </div>
          ) : !validSession ? (
            <div role="alert" className="space-y-3 py-4 text-center">
              <AlertCircle className="mx-auto h-10 w-10 text-destructive" aria-hidden="true" />
              <p className="text-body font-medium text-foreground">Enlace no válido o expirado</p>
              <p className="text-label text-muted-foreground">{copy.vencidoDetalle}</p>
              <Button asChild variant="outline" className="w-full min-h-11 sm:min-h-10">
                <Link to={copy.vencidoDestino}>
                  {copy.vencidoAccion}
                </Link>
              </Button>
            </div>
          ) : (
            <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <p className="text-body text-muted-foreground">{copy.intro}</p>
              {error && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-2">
                <Label htmlFor="new-password">Nueva contraseña</Label>
                <div className="relative">
                  <Input
                    id="new-password"
                    type={showPwd ? "text" : "password"}
                    placeholder={`Mínimo ${PASSWORD_MIN} caracteres`}
                    autoComplete="new-password"
                    maxLength={PASSWORD_MAX}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? "new-password-error" : undefined}
                    className="pr-11"
                    {...register("password")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={showPwd ? "Ocultar contraseña" : "Mostrar contraseña"}
                    aria-pressed={showPwd}
                  >
                    {showPwd ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                  </button>
                </div>
                {errors.password?.message && (
                  <p id="new-password-error" role="alert" className="text-body-sm text-destructive">{errors.password.message}</p>
                )}
                <PasswordStrengthMeter password={watch("password")} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="new-password-2">Confirmar contraseña</Label>
                <Input
                  id="new-password-2"
                  type={showPwd ? "text" : "password"}
                  placeholder="Repite tu nueva contraseña"
                  autoComplete="new-password"
                  maxLength={PASSWORD_MAX}
                  aria-invalid={Boolean(errors.password2)}
                  aria-describedby={errors.password2 ? "new-password-2-error" : undefined}
                  {...register("password2")}
                />
                {errors.password2?.message && (
                  <p id="new-password-2-error" role="alert" className="text-body-sm text-destructive">{errors.password2.message}</p>
                )}
              </div>
              <Button type="submit" className="w-full min-h-11 sm:min-h-10" loading={isSubmitting}>
                Actualizar contraseña
              </Button>
            </form>
          )}
      </AuthCard>
    </>
  );
}
