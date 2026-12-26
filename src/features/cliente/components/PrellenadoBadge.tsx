import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** Badge "Prellenado desde CSF" usado junto al label cuando el campo vino del PDF. */
export function PrellenadoBadge() {
  return (
    <Badge variant="secondary" size="sm" className="ml-2 gap-0.5 px-1.5 py-0 h-4 font-medium">
      <Sparkles aria-hidden="true" className="h-2.5 w-2.5" />
      <span aria-hidden="true">CSF</span>
      <span className="sr-only">Extraído de la CSF</span>
    </Badge>
  );
}
