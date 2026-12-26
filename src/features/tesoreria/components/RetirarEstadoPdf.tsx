import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { terminacionPdf, type CuentaPdf } from "../domain/estadoPdf";
import { ErrorEstadoPdf, reenviarEstadoPdf, retirarEstadoPdf, type EstadoPdf } from "../services/estadoPdf";

type Props = { cuenta: CuentaPdf; estado: EstadoPdf; disabled: boolean; onRetirado: () => void };

export function RetirarEstadoPdf(props: Props) {
  const { cuenta, estado } = props;
  if (estado.status === "verified" || estado.status === "withdrawn") return null;
  return <ConfirmarRetiro key={cuenta.id + estado.id + estado.version} {...props} />;
}

function ConfirmarRetiro({ cuenta, estado, disabled, onRetirado }: Props) {
  const motivoId = useId();
  const [motivo, escribir] = useState<string | null>(null);
  const [error, informar] = useState("");
  const [guardando, guardar] = useState(false);
  const enviando = useRef(false);
  const bloqueado = disabled || guardando;
  const texto = motivo?.trim() ?? "";
  async function confirmar() {
    if (bloqueado || enviando.current || texto.length < 8) return;
    const scope = captureAuthOperationScope();
    enviando.current = true;
    guardar(true);
    informar("");
    try {
      const retiro = await retirarEstadoPdf(cuenta.id, estado.id, estado.version, texto);
      if (!scope.isCurrent()) return;
      if (retiro.status !== "withdrawn") throw new ErrorEstadoPdf("Revisa la versión actual antes de reintentar.");
      // La cola conserva la entrega pendiente incluso si falla la petición inmediata.
      if (retiro.deliveredVersion < retiro.version) {
        void reenviarEstadoPdf(cuenta.id, estado.id).catch(() => undefined).finally(() => {
          if (scope.isCurrent()) onRetirado();
        });
      }
      onRetirado();
    } catch (e) {
      if (scope.isCurrent()) informar(e instanceof ErrorEstadoPdf ? e.message : "Actualiza la lista y comprueba si se retiró el PDF.");
    } finally {
      enviando.current = false;
      if (scope.isCurrent()) guardar(false);
    }
  }
  if (motivo === null) return (
    <Button type="button" variant="outline" disabled={disabled} onClick={() => escribir("")}>Retirar PDF</Button>
  );
  return (
    <div role="group" aria-label="Retirar PDF sin comprobar" className="space-y-2 text-body-sm">
      <p>Se retirará la versión {estado.version} de la cuenta •{terminacionPdf(cuenta)} {estado.currency},
        del {estado.from} al {estado.to}. El historial y el original se conservarán.
        Espera el acuse de retiro de LibrePaq antes de subir el archivo correcto.</p>
      <div className="space-y-1">
        <Label htmlFor={motivoId}>Motivo del retiro (8 a 300 caracteres)</Label>
        <Input id={motivoId} aria-label="Motivo del retiro (8 a 300 caracteres)" disabled={bloqueado} maxLength={300}
          value={motivo} onChange={(e) => escribir(e.currentTarget.value)} />
      </div>
      {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={bloqueado} onClick={() => { escribir(null); informar(""); }}>
          Cancelar
        </Button>
        <Button type="button" variant="destructive" disabled={bloqueado || texto.length < 8} onClick={confirmar}>
          {guardando ? "Retirando…" : "Confirmar retiro"}
        </Button>
      </div>
    </div>
  );
}
