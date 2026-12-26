/**
 * Banner persistente para usuarios logueados en la cuenta demo.
 * Se monta globalmente; queda oculto si el usuario no pertenece a la org demo.
 */
import { Sparkles } from "lucide-react";
import { useIsDemoUser } from "@/features/marketing/hooks/useIsDemoUser";

export function DemoModeBanner() {
  const isDemo = useIsDemoUser();
  if (!isDemo) return null;

  return (
    <div
      role="status"
      className="sticky top-0 z-toast flex items-center justify-center gap-2 bg-accent px-4 py-2 text-center text-label font-medium text-accent-foreground shadow-card sm:text-body"
    >
      <Sparkles className="h-4 w-4" aria-hidden="true" />
      <span>
        Estás explorando la <strong>demo</strong> de Libre Carga · todos los datos son de ejemplo.
      </span>
    </div>
  );
}
