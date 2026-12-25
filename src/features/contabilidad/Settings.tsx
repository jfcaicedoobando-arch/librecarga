import { useState } from "react";
import { Info, Link2, Unlink } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { FormField } from "@/components/shared/FormField";
import { hoyMx } from "@/lib/date/mx";
import { formatDate } from "@/lib/formatters";
import type { Overview } from "./bridge";
import type { BridgeRun } from "./LibrePaq";

function cutoffRules(link: Overview["link"]) {
  const originalCutoff = link?.company && link.state === "revoked" && link.cutoff;
  const pending = link?.state === "connecting" ? link.requested_cutoff ?? link.cutoff : null;
  return { originalCutoff, pending };
}

export function Settings({ result, busy, run }: { result: Overview; busy: boolean; run: BridgeRun }) {
  const [code, setCode] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [cutoff, setCutoff] = useState(() => result.link?.cutoff || hoyMx().slice(0, 7) + "-01");
  const link = result.link;
  const { originalCutoff, pending } = cutoffRules(link);
  const connected = link && ["paused", "active"].includes(link.state);
  const maxCutoff = originalCutoff || hoyMx();

  if (connected) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link2 className="size-4 text-accent" aria-hidden />
            Empresa vinculada
          </CardTitle>
          <CardDescription>Empresa en LibrePaq · {link.company}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-body-sm text-muted-foreground">
            Al activar, los eventos se envían cada cinco minutos. El contador aprueba las propuestas en LibrePaq.
          </p>
          <div className="flex flex-wrap gap-2">
            {result.canManage && link.state === "paused" && (
              <Button disabled={busy} loading={busy} onClick={() => run.mutate({ action: "seed" })}>
                Preparar históricos y saldos abiertos
              </Button>
            )}
            {result.canManage && (
              <Button variant="outline" disabled={busy} onClick={() => setConfirmRevoke(true)}>
                <Unlink className="mr-2 size-4" aria-hidden />
                Desvincular empresa
              </Button>
            )}
          </div>
          <ConfirmActionDialog
            open={confirmRevoke}
            onOpenChange={(open) => { if (open || !busy) setConfirmRevoke(open); }}
            title="Desvincular empresa de LibrePaq"
            description="Se detendrán los envíos y se revocará la credencial de esta empresa."
            confirmLabel="Confirmar desvinculación"
            variant="destructive"
            isPending={busy}
            onConfirm={() => {
              setConfirmRevoke(false);
              run.mutate({ action: "revoke" });
            }}
          />
        </CardContent>
      </Card>
    );
  }

  if (!result.canManage) {
    return (
      <Alert>
        <Info className="size-4" aria-hidden />
        <AlertDescription>Un administrador debe vincular la empresa.</AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Link2 className="size-4 text-accent" aria-hidden />
          Vincular empresa con LibrePaq
        </CardTitle>
        <CardDescription>
          Genera el código en Integraciones → LibreCarga con el mismo RFC. La conexión inicia en pausa para revisar los históricos.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const fechaCorte = pending ?? cutoff;
            if (busy || !fechaCorte) return;
            run.mutate({ action: "connect", options: { code: code.trim(), cutoff: fechaCorte } });
          }}
        >
          <FormField label="Código temporal de LibrePaq" htmlFor="librepaq-code" required>
            <Input
              id="librepaq-code"
              aria-label="Código temporal de LibrePaq"
              type="password"
              required
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </FormField>
          <FormField label="Fecha de corte" htmlFor="librepaq-cutoff" required>
            <DatePickerMx
              id="librepaq-cutoff"
              aria-label="Fecha de corte"
              allowClear={false}
              max={maxCutoff}
              readOnly={!!pending}
              value={pending ?? cutoff}
              onChange={setCutoff}
              className="w-full"
            />
          </FormField>
          {pending && (
            <Alert>
              <Info className="size-4" aria-hidden />
              <AlertDescription>Reintenta la vinculación con la fecha del intento pendiente.</AlertDescription>
            </Alert>
          )}
          {originalCutoff && (
            <p className="text-body-sm text-muted-foreground">
              Conserva el corte del {formatDate(originalCutoff)} o elige una fecha anterior para incluir más meses. Si ya hay aperturas aprobadas o vinculadas, conserva el corte original.
            </p>
          )}
          <Button disabled={busy || !(pending ?? cutoff)} loading={busy} type="submit">
            Vincular empresa
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
