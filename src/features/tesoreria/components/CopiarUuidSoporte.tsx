import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CopiarUuidSoporte({ uuid }: { uuid: string }) {
  const [aviso, mostrar] = useState("");
  async function copiar() {
    try {
      await navigator.clipboard.writeText(uuid);
      mostrar("UUID copiado");
    } catch {
      mostrar("Selecciona el UUID en la nota y cópialo manualmente.");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={copiar}>
        <Copy aria-hidden="true" className="mr-1 h-4 w-4" />Copiar UUID
      </Button>
      <span role="status" className="text-body-sm text-muted-foreground">{aviso}</span>
    </div>
  );
}
