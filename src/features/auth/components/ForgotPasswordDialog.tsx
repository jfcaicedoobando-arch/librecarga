import { useEffect, useRef, useState } from "react";
import { requestPasswordReset } from "@/features/auth/services";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle2, AlertCircle, KeyRound } from "lucide-react";
import { translateAuthError } from "@/lib/auth/translateAuthError";
import { FormDialogShell } from "@/components/shared/FormDialogShell";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultEmail?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordDialog({ open, onOpenChange, defaultEmail = "" }: Props) {
  const [email, setEmail] = useState(defaultEmail);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && defaultEmail && !email) setEmail(defaultEmail);
  }, [open, defaultEmail, email]);

  useEffect(() => () => {
    if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current);
  }, []);

  const handleClose = (next: boolean) => {
    if (!next && loading) return;
    if (!next) {
      if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => {
        setSent(false);
        setError(null);
        setLoading(false);
      }, 200);
    }
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Ingresa tu correo electrónico.");
      emailInputRef.current?.focus();
      return;
    }
    if (!EMAIL_REGEX.test(trimmed)) {
      setError("Ingresa un correo electrónico válido.");
      emailInputRef.current?.focus();
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await requestPasswordReset(trimmed, `${window.location.origin}/reset-password`);
      setSent(true);
    } catch (err) {
      setError(translateAuthError(err instanceof Error ? err.message : null));
      emailInputRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={handleClose}
      icon={KeyRound}
      title="Recuperar contraseña"
      description="Te enviaremos un enlace a tu correo para que puedas crear una nueva contraseña."
      size="md"
      busy={loading}
      footer={
        sent ? (
          <Button type="button" variant="outline" onClick={() => handleClose(false)}>Cerrar</Button>
        ) : (
          <>
            <Button type="button" variant="ghost" onClick={() => handleClose(false)} disabled={loading}>Cancelar</Button>
            <Button type="submit" form="forgot-password-form" loading={loading}>
              Enviar enlace
            </Button>
          </>
        )
      }
    >
      {sent ? (
        <div role="status" className="space-y-3 py-2 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-accent" aria-hidden="true" />
          <p className="text-body font-medium text-foreground">Enlace enviado</p>
          <p className="text-label text-muted-foreground">
            Revisa la bandeja de entrada de <strong>{email.trim()}</strong>. El enlace expira en 1 hora.
          </p>
        </div>
      ) : (
        <form id="forgot-password-form" noValidate onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
              <AlertDescription id="forgot-email-error">{error}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-2">
            <Label htmlFor="forgot-email">Email</Label>
            <Input
              ref={emailInputRef}
              id="forgot-email"
              name="email"
              type="email"
              spellCheck={false}
              autoComplete="email"
              placeholder="usuario@empresa.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "forgot-email-error" : undefined}
              required
              autoFocus
            />
          </div>
        </form>
      )}
    </FormDialogShell>
  );
}
