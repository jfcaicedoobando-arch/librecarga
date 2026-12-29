import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatFechaHora } from "@/lib/formatters";

const servidor = (import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "") + "/functions/v1/mcp-librecarga";

type Props = {
  credencial?: { id: string; token: string; vence: string };
  ocupado: boolean;
  lleno: boolean;
  emitir: (nombre: string, preparar: boolean) => void;
  copiar: (valor: string, texto: string) => Promise<void>;
  ocultar: () => void;
};

export function FormularioConexionMcp({ credencial, ocupado, lleno, emitir, copiar, ocultar }: Props) {
  const [nombre, setNombre] = useState("");
  const [preparar, habilitar] = useState(false);

  function enviar(event: FormEvent) {
    event.preventDefault();
    emitir(nombre.trim(), preparar);
  }

  return (
  <section className="lc-section lc-editor space-y-3" aria-labelledby="conectar-mcp">
    <SectionHeading id="conectar-mcp" as="h2" variant="section">Conectar asistente</SectionHeading>
    <p>La clave dura 7 días y aplica a las cuentas de esta empresa. Permitir propuestas no autoriza a emitir ni a cancelar comprobantes.</p>
    <p className="break-all text-muted-foreground">{servidor}</p>
    <Button variant="outline" onClick={() => void copiar(servidor, "Dirección del servidor MCP copiada.")}>Copiar dirección del servidor</Button>
    <details className="space-y-2">
      <summary className="cursor-pointer font-medium">Configurar Codex</summary>
      <p>Agrega el servidor HTTP con esta dirección y configura la clave mediante una variable de entorno privada o el almacenamiento seguro de tu cliente. La clave se envía como token Bearer. Evita pegarla en conversaciones o guardarla en texto plano.</p>
    </details>
    {credencial ? (
      <div className="space-y-2" data-sentry-block="">
        <p>Clave {credencial.id.slice(0, 8)} disponible para copiar durante un minuto. Vence {formatFechaHora(credencial.vence)}.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void copiar(credencial.token, "Clave copiada. Guárdala en la configuración privada de tu cliente MCP.")}>Copiar clave</Button>
          <Button variant="outline" onClick={ocultar}>Ya la guardé</Button>
        </div>
      </div>
    ) : (
      <form className="space-y-3" onSubmit={enviar}>
        <div className="max-w-md space-y-1">
          <Label htmlFor="nombre-asistente-mcp">Nombre del asistente</Label>
          <Input id="nombre-asistente-mcp" value={nombre} placeholder="Codex" maxLength={60} onChange={event => setNombre(event.target.value)} required />
        </div>
        <div className="flex min-h-10 items-center gap-2">
          <Checkbox id="permitir-propuestas-mcp" checked={preparar} onCheckedChange={v => habilitar(v === true)} />
          <Label htmlFor="permitir-propuestas-mcp" className="font-normal">Permitir también preparar propuestas</Label>
        </div>
        <Button type="submit" disabled={ocupado || lleno || !nombre.trim()}>Generar clave por 7 días</Button>
        {lleno && <p>Ya tienes cinco conexiones activas. Revoca una para emitir otra.</p>}
      </form>
    )}
  </section>
  );
}
