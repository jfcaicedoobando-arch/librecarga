import { Link } from "react-router";
import { ArrowRight, Calendar } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { LEGAL_CONTENT_APPROVED } from "@/features/legal";
import { FOOTER, HERO } from "../routes/landingCopy";

export const DEMO_GUIADA_MAILTO = `mailto:${FOOTER.contact}?subject=${encodeURIComponent("Quiero una demo guiada de Libre Carga")}`;

interface MarketingPrimaryCtaProps {
  size?: ButtonProps["size"];
  className?: string;
  signupLabel?: string;
  approved?: boolean;
}

/**
 * CTA principal de marketing: mientras el contenido legal no esté aprobado
 * (`LEGAL_CONTENT_APPROVED === false`), evita enviar a `/login?tab=signup` y
 * ofrece agendar una demo guiada por correo.
 */
export function MarketingPrimaryCta({
  size = "lg",
  className,
  signupLabel = HERO.primaryCta,
  approved = LEGAL_CONTENT_APPROVED,
}: MarketingPrimaryCtaProps) {
  if (approved) {
    return (
      <Button asChild size={size} className={className}>
        <Link to={ROUTES.LOGIN_SIGNUP}>
          {signupLabel} <ArrowRight className="ml-1 size-4" aria-hidden="true" />
        </Link>
      </Button>
    );
  }
  return (
    <Button asChild size={size} className={className}>
      <a href={DEMO_GUIADA_MAILTO}>
        <Calendar className="mr-1 size-4" aria-hidden="true" /> Agendar demo guiada
      </a>
    </Button>
  );
}
