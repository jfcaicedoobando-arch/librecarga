import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { ProbarDemoButton } from "@/features/marketing/components/ProbarDemoButton";
import { LEGAL_CONTENT_APPROVED } from "@/features/legal";
import { ROUTES } from "@/constants/routes";

const links = [
  { href: "/#recorrido", label: "Recorrido" },
  { href: "/#modulos", label: "Módulos" },
  { href: "/#como-funciona", label: "Cómo funciona" },
  { href: "/#precio", label: "Precio" },
  { href: "/#recursos", label: "Recursos" },
  { href: "/#faq", label: "Preguntas" },
];


export function LandingNav() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-border/40 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link to={ROUTES.LANDING} className="flex shrink-0 items-center gap-2.5 rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring" aria-label="Libre Carga">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-surface p-1 ring-1 ring-border/40 shadow-xs">
            <img src="/librecarga-logo.webp" alt="" width={36} height={36} className="h-full w-full object-contain" />
          </span>
          <span className="whitespace-nowrap text-lg font-semibold tracking-tight text-foreground">
            Libre Carga
          </span>
        </Link>


        <nav className="hidden items-center gap-8 lg:flex" aria-label="Principal">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {l.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <Button asChild variant="ghost" size="sm">
            <Link to={ROUTES.LOGIN}>Iniciar sesión</Link>
          </Button>
          <ProbarDemoButton size="sm" variant="outline" />
          {LEGAL_CONTENT_APPROVED && (
            <Button asChild size="sm">
              <Link to={ROUTES.LOGIN_SIGNUP}>Crear cuenta gratis</Link>
            </Button>
          )}
        </div>

        <button
          type="button"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-2 text-foreground lg:hidden focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>

      </div>

      {open && (
        <div className="border-t border-border bg-background lg:hidden">
          <nav className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-3" aria-label="Móvil">

            {links.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {l.label}
              </a>
            ))}
            <div className={LEGAL_CONTENT_APPROVED ? "mt-2 grid grid-cols-2 gap-2" : "mt-2 grid grid-cols-1 gap-2"}>
              <Button asChild variant="outline" size="sm">
                <Link to={ROUTES.LOGIN}>Iniciar sesión</Link>
              </Button>
              {LEGAL_CONTENT_APPROVED && (
                <Button asChild size="sm">
                  <Link to={ROUTES.LOGIN_SIGNUP}>Crear cuenta</Link>
                </Button>
              )}
              <ProbarDemoButton size="sm" variant="secondary" className={LEGAL_CONTENT_APPROVED ? "col-span-2" : undefined} />
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
