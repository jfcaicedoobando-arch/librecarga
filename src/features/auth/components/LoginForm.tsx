import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { signInWithEmail, resolveLandingRoute } from "@/features/auth/services";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Eye, EyeOff, AlertCircle } from "lucide-react";
import { translateAuthError } from "@/lib/auth/translateAuthError";
import { resolveDeepLinkDestino } from "@/features/auth/utils/deepLink";

// UIB-03: formato mínimo de email (no RFC completo — sólo evitar mandar basura
// al servidor y recibir el genérico "credenciales incorrectas").
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Props {
  onForgotPassword: () => void;
  onEmailChange?: (email: string) => void;
}

export function LoginForm({ onForgotPassword, onEmailChange }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    // UIB-02: validar en cliente antes de pegarle al servidor (evita el error
    // crudo en inglés de Supabase Auth con campos vacíos).
    if (!email.trim() || !password) {
      setLoginError("Ingresa tu email y tu contraseña.");
      if (!email.trim()) emailRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }
    if (!EMAIL_RE.test(email.trim())) {
      setLoginError("Escribe un email válido (ej. usuario@empresa.com).");
      emailRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      const { role } = await signInWithEmail(email, password);
      // B-104: si el guard del portal mandó al login desde un deep-link,
      // regresar a la ruta pedida — sólo si pertenece al área del rol
      // (defensa contra open-redirect).
      const from = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from;
      const destino = resolveDeepLinkDestino(role, from) ?? resolveLandingRoute(role);
      navigate(destino, { replace: true });
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Error desconocido";
      const friendly = translateAuthError(raw);
      setLoginError(friendly);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleLogin} className="space-y-4" noValidate>
      {loginError && (
        <Alert
          variant="destructive"
          role="alert"
          // VB-17: centra el icono verticalmente respecto al texto cuando
          // el mensaje envuelve a dos líneas (default: icono fijo en top-4).
          className="[&>svg]:top-1/2 [&>svg]:-translate-y-1/2"
        >
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription id="login-error">{loginError}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          ref={emailRef}
          id="email"
          name="email"
          type="email"
          spellCheck={false}
          placeholder="usuario@empresa.com"
          value={email}
          onChange={(e) => { setEmail(e.target.value); onEmailChange?.(e.target.value); if (loginError) setLoginError(null); }}
          aria-invalid={Boolean(loginError)}
          aria-describedby={loginError ? "login-error" : undefined}
          required
          autoComplete="email"
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="password">Contraseña</Label>
          <Button type="button" variant="link" size="sm" onClick={onForgotPassword} className="h-auto min-h-11 sm:min-h-0 py-2 sm:py-1 px-0 text-label">
            ¿Olvidaste tu contraseña?
          </Button>
        </div>
        <div className="relative">
          <Input
            ref={passwordRef}
            id="password"
            name="password"
            type={showPwd ? "text" : "password"}
            placeholder="Tu contraseña"
            value={password}
            onChange={(e) => { setPassword(e.target.value); if (loginError) setLoginError(null); }}
            onKeyUp={(e) => setCapsOn(e.getModifierState && e.getModifierState("CapsLock"))}
            onKeyDown={(e) => setCapsOn(e.getModifierState && e.getModifierState("CapsLock"))}
            aria-invalid={Boolean(loginError)}
            aria-describedby={loginError ? "login-error" : undefined}
            required
            /* Ola 9 · B2: el inicio de sesión no impone la política (usuarios
               antiguos pueden tener contraseñas más cortas); la política vive en
               `src/lib/passwords/policy.ts` y aplica en alta/cambio. */

            autoComplete="current-password"
            spellCheck={false}
            className="pr-11"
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
        {capsOn && (
          <p role="status" className="text-label text-warning flex items-center gap-1">
            <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" /> Bloq Mayús está activado
          </p>
        )}
      </div>
      <Button type="submit" className="w-full min-h-11 sm:min-h-10" loading={loading}>
        Iniciar sesión
      </Button>
    </form>
  );
}
