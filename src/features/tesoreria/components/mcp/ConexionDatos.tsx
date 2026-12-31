import { Badge, type BadgeProps } from "@/components/ui/badge";
import { formatFechaHora } from "@/lib/formatters";
import type { AccesoMcp } from "../../services/mcp";

const estados = {
  pendiente: { etiqueta: "Pendiente de conexión", variante: "neutral" },
  conectada: { etiqueta: "Conectado", variante: "success" },
  por_vencer: { etiqueta: "Vence en menos de 24 horas", variante: "warning" },
  expirada: { etiqueta: "Expirado", variante: "destructive" },
  revocada: { etiqueta: "Revocado o sin permiso", variante: "neutral" },
} satisfies Record<AccesoMcp["estado"], { etiqueta: string; variante: BadgeProps["variant"] }>;

export function ConexionDatos({ acceso }: { acceso: AccesoMcp }) {
  const { etiqueta, variante } = estados[acceso.estado];
  return (
    <div className="min-w-0 space-y-1 break-words">
      <p className="font-medium">{acceso.nombre} · {acceso.id.slice(0, 8)}</p>
      <Badge variant={variante}>{etiqueta}</Badge>
      <p>{acceso.modular ? "Consulta por módulos" : acceso.preparar ? "Consulta y preparación" : "Solo consulta"} · {acceso.modo === "oauth" ? "OAuth" : "Clave manual"}</p>
      <p className="text-muted-foreground">
        Emitido {formatFechaHora(acceso.creado)} · Vence {formatFechaHora(acceso.vence)}
      </p>
      {acceso.ultimo_uso && <p className="text-muted-foreground">Último uso {formatFechaHora(acceso.ultimo_uso)}</p>}
      {acceso.revocado && <p className="text-muted-foreground">Revocado {formatFechaHora(acceso.revocado)}</p>}
    </div>
  );
}
