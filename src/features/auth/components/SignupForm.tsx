import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { signUpWithEmail } from "@/features/auth/services";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormField } from "@/components/shared/FormField";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle2, AlertCircle, Eye, EyeOff } from "lucide-react";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { translateAuthError } from "@/lib/auth/translateAuthError";
import { getFirstFieldError } from "./SignupForm.helpers";
import { PASSWORD_MIN, PASSWORD_MAX } from "@/lib/passwords/policy";
import { signupSchema, type SignupFields, type SignupValues } from "./SignupForm.schema";
import { PasswordStrengthMeter } from "@/components/shared/PasswordStrengthMeter";


export function SignupForm() {
  const [signupDone, setSignupDone] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);
  const [mostrarContrasena, setMostrarContrasena] = useState(false);

  const form = useForm<SignupFields, unknown, SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      name: "",
      company: "",
      phone: "",
      email: "",
      password: "",
      password2: "",
      acceptTerms: false,
    },
  });

  const onSubmit = async (v: SignupValues) => {
    setSignupError(null);
    try {
      await signUpWithEmail({
        email: v.email,
        password: v.password,
        fullName: v.name,
        companyName: v.company.trim(),
        phone: v.phone?.trim() || undefined,
        redirectTo: `${window.location.origin}/onboarding`,
      });
      setSignupDone(true);
      notifySuccess(undefined, { title: "Cuenta creada", description: "Revisa tu correo para confirmar tu cuenta." });
    } catch (err) {
      const friendly = translateAuthError(err instanceof Error ? err.message : null);
      setSignupError(friendly);
      notifyError(undefined, {
        title: "No pudimos crear la cuenta",
        description: friendly,
        error: err,
        method: "HANDLE_SIGNUP",
      });
    }
  };

  if (signupDone) {
    return (
      <div role="status" className="space-y-3 py-4 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-accent" aria-hidden="true" />
        <p className="text-body font-medium text-foreground">¡Listo! Te enviamos un correo de confirmación.</p>
        <p className="text-label text-muted-foreground">Abre el enlace para activar tu cuenta y entrar a Libre Carga.</p>
      </div>
    );
  }

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = form;
  const alertMessage = signupError ?? (getFirstFieldError(errors) ? "Revisa los campos indicados." : null);

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      {alertMessage && (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{alertMessage}</AlertDescription>
        </Alert>
      )}
      <FormField label="Nombre completo" error={errors.name?.message}>
        <Input id="signup-name" type="text" placeholder="Juan Pérez" autoComplete="name" {...register("name")} />
      </FormField>
      <FormField label="Nombre de empresa" error={errors.company?.message}>
        <Input
          id="signup-company"
          type="text"
          placeholder="Mi Agencia Aduanal S.A. de C.V."
          autoComplete="organization"
          {...register("company")}
        />
      </FormField>
      <FormField label="Teléfono" hint="(opcional)" error={errors.phone?.message}>
        <Input
          id="signup-phone"
          type="tel"
          placeholder="55 1234 5678"
          autoComplete="tel"
          inputMode="tel"
          {...register("phone")}
        />
      </FormField>
      <FormField label="Email de trabajo" error={errors.email?.message}>
        <Input id="signup-email" type="email" spellCheck={false} placeholder="tu@agencia.com" autoComplete="email" {...register("email")} />
      </FormField>
      <FormField label="Contraseña" error={errors.password?.message}>
        <div className="relative">
          <Input
            id="signup-password"
            type={mostrarContrasena ? "text" : "password"}
            placeholder={`Mínimo ${PASSWORD_MIN} caracteres`}
            autoComplete="new-password"
            maxLength={PASSWORD_MAX}
            className="pr-11"
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setMostrarContrasena((v) => !v)}
            className="absolute right-0 top-1/2 -translate-y-1/2 flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            aria-controls="signup-password signup-password2"
            aria-label={mostrarContrasena ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={mostrarContrasena}
          >
            {mostrarContrasena ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          </button>
        </div>
        <PasswordStrengthMeter password={form.watch("password")} />
      </FormField>

      <FormField label="Confirmar contraseña" error={errors.password2?.message}>
        <Input
          id="signup-password2"
          type={mostrarContrasena ? "text" : "password"}
          placeholder="Repite tu contraseña"
          autoComplete="new-password"
          maxLength={PASSWORD_MAX}
          {...register("password2")}
        />
      </FormField>
      <div className="flex items-start gap-2.5 py-1 text-label font-normal text-muted-foreground">
        <Controller
          control={control}
          name="acceptTerms"
          render={({ field }) => (
            <Checkbox
              id="signup-accept-terms"
              className="mt-0.5"
              aria-invalid={!!errors.acceptTerms}
              aria-describedby={errors.acceptTerms ? "signup-terms-error" : undefined}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
              ref={field.ref}
            />
          )}
        />
        <p className="leading-snug">
          <Label htmlFor="signup-accept-terms" className="inline cursor-pointer text-label font-normal text-muted-foreground">
            Acepto los
          </Label>{" "}
          <a href="/legal/terminos" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
            Términos
          </a>{" "}
          y el{" "}
          <a href="/legal/privacidad" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
            Aviso de privacidad
          </a>
          .
        </p>
      </div>
      {errors.acceptTerms && <p id="signup-terms-error" role="alert" className="text-body-sm text-destructive">{errors.acceptTerms.message}</p>}
      <Button type="submit" className="w-full min-h-11 sm:min-h-10" loading={isSubmitting}>
        Crear cuenta gratis
      </Button>
    </form>
  );
}
