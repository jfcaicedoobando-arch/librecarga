import { useState } from "react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { todayLocalISO } from "@/lib/date/today";
import type { Overview } from "./bridge";
import type { BridgeRun } from "./LibrePaq";
import { HistoryPlanner } from "./HistoryPlanner";

function cutoffRules(link: Overview["link"]) {
  const originalCutoff = link?.company && link.state === "revoked" && link.cutoff;
  const pending = link?.state === "connecting" ? link.requested_cutoff ?? link.cutoff : null;
  const canRecover = !!(pending && link?.conciliacion_2027 && link.company && link.requested_cutoff);
  return { originalCutoff, pending, canRecover };
}

function isCutoffValid(fechaInvalida: boolean, fecha: string): boolean {
  return !fechaInvalida && Boolean(fecha);
}

function ConnectedSettings({ org, link, canManage, busy, run }: {
  org: string; link: NonNullable<Overview["link"]>; canManage: boolean; busy: boolean; run: BridgeRun;
}) {
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  return (
    <>
      <p className="break-all">Empresa en LibrePaq · {link.company}</p>
      <p className="text-body-sm text-muted-foreground">
        Al activar, los eventos se envían cada cinco minutos. El contador aprueba las propuestas en LibrePaq.
      </p>
      {link.conciliacion_2027 && (
        <p className="text-body-sm">
          Los PDF bancarios se comparten con el despacho desde Tesorería incluso con los envíos contables en pausa.
          La suspensión técnica o la revocación del vínculo detienen también la entrega de los PDF.
        </p>
      )}
      {link.cutoff ? (
        <HistoryPlanner
          key={[link.company, link.cutoff, link.history_month, canManage].join("-")}
          org={org} link={link} canManage={canManage} run={run}
        />
      ) : <p>Falta la fecha de inicio para revisar los históricos.</p>}
      {canManage && (
        <div className="space-y-2">
          <Button variant="outline" disabled={busy} onClick={() => setConfirmRevoke(true)}>
            Desvincular empresa
          </Button>
          <ConfirmActionDialog
            open={confirmRevoke}
            onOpenChange={(o) => { if (!busy) setConfirmRevoke(o); }}
            title="Desvincular empresa"
            description="Se detendrán los envíos y se revocará la credencial de esta empresa."
            confirmLabel="Confirmar desvinculación"
            variant="destructive"
            isPending={busy}
            onConfirm={() => { setConfirmRevoke(false); run.mutate({ action: "revoke" }); }}
          />
        </div>
      )}
    </>
  );
}

export function Settings({ org, result, busy, run }: { org: string; result: Overview; busy: boolean; run: BridgeRun }) {
  const [code, setCode] = useState("");
  const [cutoff, setCutoff] = useState(() => result.link?.cutoff || todayLocalISO().slice(0, 7) + "-01");
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const link = result.link;
  const { originalCutoff, pending, canRecover } = cutoffRules(link);
  const fechaElegida = pending ?? cutoff;
  const fechaOk = isCutoffValid(fechaInvalida, fechaElegida);
  if (link && ["paused", "active"].includes(link.state)) {
    return <ConnectedSettings org={org} link={link} canManage={result.canManage} busy={busy} run={run} />;
  }
  if (!result.canManage) return <p>Un administrador debe vincular la empresa.</p>;
  return (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (busy || !fechaOk) return;
              run.mutate({ action: "connect", options: { code: code.trim(), cutoff: fechaElegida } });
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="librepaq-codigo-temporal">Código temporal de LibrePaq</Label>
              <Input
                id="librepaq-codigo-temporal"
                aria-label="Código temporal de LibrePaq"
                type="password"
                required
                autoComplete="off"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div className="block space-y-1">
              <Label htmlFor="librepaq-inicio-integracion">Fecha de inicio de la integración</Label>
              <DatePickerMx
                id="librepaq-inicio-integracion"
                aria-label="Fecha de inicio de la integración"
                aria-describedby="inicio-integracion-ayuda"
                aria-required
                max={originalCutoff || todayLocalISO()}
                allowClear={false}
                readOnly={!!pending}
                value={pending ?? cutoff}
                onInvalidChange={setFechaInvalida}
                onChange={setCutoff}
              />
            </div>
            <p id="inicio-integracion-ayuda" className="text-body-sm text-muted-foreground">
              Incluye los movimientos de ese día en adelante. Los saldos pendientes de días anteriores se revisan
              como saldos iniciales. Esta fecha no activa los envíos ni cambia el expediente fiscal.
            </p>
            {pending && <p>Al reintentar se conserva la fecha de inicio que ya elegiste.</p>}
            {canRecover && pending && (
              <div className="space-y-2">
                <p>Si LibrePaq ya confirmó la conexión, puedes recuperar el acuse sin otro código. Los envíos seguirán en pausa.</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run.mutate({ action: "connect", options: { recoverReceipt: true, cutoff: pending } })}
                >
                  Recuperar acuse de LibrePaq
                </Button>
              </div>
            )}
            {originalCutoff && (
              <p className="text-body-sm">La integración anterior comenzaba el {originalCutoff}. Puedes elegir una fecha anterior si aún no hay saldos iniciales aprobados o vinculados.</p>
            )}
            <p className="text-body-sm text-muted-foreground">
              Genera el código en Integraciones → LibreCarga con el mismo RFC. La conexión inicia en pausa para
              revisar los históricos.
            </p>
            <Button disabled={busy || !fechaOk} type="submit">Vincular empresa</Button>
          </form>
  );
}
