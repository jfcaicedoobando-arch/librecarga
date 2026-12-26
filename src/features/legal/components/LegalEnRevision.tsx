import { LEGAL_CONTACT_EMAIL } from "@/features/legal/config";
import { COPY_LEGAL } from "@/lib/copy/publicoCopy";

/**
 * UIB-08: aviso neutro que sustituye al cuerpo borrador mientras
 * `LEGAL_CONTENT_APPROVED` sea `false`. No contiene texto legal.
 */
export interface LegalEnRevisionProps {
  /** Texto introductorio del enlace de contacto. */
  contacto?: string;
}

export function LegalEnRevision({ contacto = COPY_LEGAL.contacto }: LegalEnRevisionProps = {}) {
  return (
    <div className="mt-8 rounded-lg border border-border bg-muted/40 px-5 py-8 text-center">
      <p className="text-body text-foreground">
        {COPY_LEGAL.enRevision}
      </p>
      <p className="mt-2 text-label text-muted-foreground">
        {contacto}{" "}
        <a className="text-accent hover:underline" href={`mailto:${LEGAL_CONTACT_EMAIL}`}>
          {LEGAL_CONTACT_EMAIL}
        </a>
        .
      </p>
    </div>
  );
}
