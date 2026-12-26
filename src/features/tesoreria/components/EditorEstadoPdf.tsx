import { useId, useState } from "react";
import { AlertCircle } from "lucide-react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  lecturaPdf, lecturaVacia, revisarLecturaPdf, totalesPdf,
  type LecturaPdf, type CuentaPdf,
} from "../domain/estadoPdf";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { describirCotejo, filasIguales, motivoValido, type DecisionPdf, type EvaluacionPdf } from "../domain/revisionPdf";
import { useCotejoTextoPdf } from "../hooks/useCotejoTextoPdf";
import type { EstadoPdf } from "../services/estadoPdf";
import { CotejoTextoPdf } from "./CotejoTextoPdf";
import { MovimientosEstadoPdf } from "./MovimientosEstadoPdf";
import { ResumenEstadoPdf } from "./ResumenEstadoPdf";

function requiereAutorizacion(pendiente: EvaluacionPdf | undefined, acepto: boolean, motivo: string) {
  return !!pendiente && (!acepto || !motivoValido(motivo));
}

function paginasOriginal(estado: EstadoPdf) {
  return estado.pagesDetected === undefined ? estado.lectura?.pages : estado.pagesDetected;
}

function leerInicialPdf(estado: EstadoPdf, paginasDetectadas: number | null | undefined): LecturaPdf {
  const inicial = estado.lectura ?? lecturaVacia();
  return paginasDetectadas && inicial.pages !== paginasDetectadas
    ? { ...inicial, pages: paginasDetectadas, readPages: [] }
    : inicial;
}

function hayCambiosEditor(datos: LecturaPdf, inicial: LecturaPdf, motivo: string, acepto: boolean, confirmado: boolean) {
  return JSON.stringify(datos) !== JSON.stringify(inicial) || motivo.trim().length > 0 || acepto || confirmado;
}

function esLecturaBloqueada(errores: number, obsoleto: boolean, cotejoBloqueado: boolean, f: { from: boolean; to: boolean; lines: boolean }) {
  return errores > 0 || obsoleto || cotejoBloqueado || f.from || f.to || f.lines;
}

export function EditorEstadoPdf({ cuenta, estado, ocupado, obsoleto, guardar, cerrar }: {
  cuenta: CuentaPdf; estado: EstadoPdf; ocupado: boolean; obsoleto: boolean;
  guardar: (lectura: LecturaPdf, decision?: DecisionPdf, diferenciaLocal?: boolean) => void | Promise<EvaluacionPdf | void>;
  cerrar: () => void;
}) {
  const confirmId = useId();
  const headingId = useId();
  const motivoId = useId();
  const aceptoId = useId();
  const paginasDetectadas = paginasOriginal(estado);
  const [inicial] = useState(() => leerInicialPdf(estado, paginasDetectadas));
  const [datos, actualizar] = useState(inicial);
  const [confirmado, confirmar] = useState(false);
  const [pendiente, solicitar] = useState<EvaluacionPdf>();
  const [motivo, justificar] = useState("");
  const [acepto, aceptar] = useState(false);
  const [confirmCerrar, setConfirmCerrar] = useState(false);
  const [fechasInvalidas, setFechasInvalidas] = useState({ from: false, to: false, lines: false });
  const hayCambios = hayCambiosEditor(datos, inicial, motivo, acepto, confirmado);
  const reiniciar = () => { confirmar(false); solicitar(undefined); justificar(""); aceptar(false); };
  const cambiar = (campos: Partial<LecturaPdf>) => {
    actualizar((anterior) => ({ ...anterior, ...campos, status: "review" }));
    reiniciar();
  };
  const errores = revisarLecturaPdf(datos, cuenta, estado);
  const cotejo = useCotejoTextoPdf(cuenta.id, estado, datos);
  const hayFechaInvalida = fechasInvalidas.from || fechasInvalidas.to || fechasInvalidas.lines;
  const bloqueado = esLecturaBloqueada(errores.length, obsoleto, cotejo.bloqueado, fechasInvalidas);
  const totales = totalesPdf(datos);
  const mostrar = (n: number) => formatoImporteRevision(n / 100, cuenta.moneda);
  const repetidas = filasIguales(datos);
  const permiteBorrador = estado.status !== "verified" && !hayFechaInvalida && lecturaPdf.safeParse(datos).success;

  async function comprobar() {
    const lectura = { ...datos, status: "verified" as const };
    if (pendiente) {
      await guardar(lectura, { firma: pendiente.firma, confirmo: true, acepto: true, motivo: motivo.trim() });
      return;
    }
    const resultado = await (cotejo.revisado ? guardar(lectura, undefined, true) : guardar(lectura));
    if (resultado) solicitar(resultado);
  }

  return (
    <Card>
      <CardContent className="p-4">
        <fieldset disabled={ocupado} aria-labelledby={headingId} className="min-w-0 space-y-4">
          <SectionHeading as="h3" id={headingId}>Revisión del PDF · versión {estado.version}</SectionHeading>
          {estado.status === "verified" && (
            <p className="text-body-sm">
              Corrige cada fila en su lugar. Si ya la vinculaste, justifica primero la reversión. Las demás filas
              conservan sus vínculos. Los renglones con historial se conservan y las versiones anteriores quedan registradas.
            </p>
          )}
          <p className="text-body-sm text-muted-foreground">Compara la apertura con el cierre anterior, también en meses sin movimientos.</p>
          <ResumenEstadoPdf
            datos={datos}
            cambiar={cambiar}
            paginasFijas={!!paginasDetectadas}
            disabled={ocupado}
            onFechaInvalida={(campo, inv) => setFechasInvalidas((prev) => ({ ...prev, [campo]: inv }))}
          />
          <MovimientosEstadoPdf
            lineas={datos.lines} desde={datos.from} hasta={datos.to}
            cambiar={(lines) => cambiar({ lines })} disabled={ocupado}
            onInvalidChange={(inv) => setFechasInvalidas((prev) => ({ ...prev, lines: inv }))}
          />
          <div className="space-y-3 rounded-md bg-muted/40 p-3 text-body-sm">
            <p className="tabular-nums font-medium">
              Detalle calculado · {totales.creditCount} abonos por {mostrar(totales.credits)} y {totales.debitCount} cargos por {mostrar(totales.debits)}.
            </p>
            {errores.length > 0 && (
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden />
                <AlertDescription>
                  <ul className="list-disc space-y-1 pl-4">
                    {errores.map((aviso) => <li key={aviso}>{aviso}</li>)}
                  </ul>
                </AlertDescription>
              </Alert>
            )}
            {repetidas && (
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden />
                <AlertDescription>Hay movimientos idénticos. Comprueba cada repetición en el original.</AlertDescription>
              </Alert>
            )}
            <CotejoTextoPdf resultado={cotejo} alCambiar={reiniciar} />
            {obsoleto && (
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden />
                <AlertDescription>La versión cambió. Conserva tus correcciones y vuelve a abrir la lectura actual.</AlertDescription>
              </Alert>
            )}
            <div className="flex items-start gap-2">
              <Checkbox id={confirmId} checked={confirmado} disabled={bloqueado}
                onCheckedChange={(v) => v === true ? confirmar(true) : reiniciar()} />
              <Label htmlFor={confirmId} className="font-normal leading-snug">
                Cotejé los saldos y todos los movimientos con el PDF, incluidas las posibles repeticiones.
              </Label>
            </div>
            {pendiente && (
              <div className="space-y-2 border-t pt-3">
                <Alert variant="destructive">
                  <AlertCircle className="size-4" aria-hidden />
                  <AlertDescription>El servidor requiere una revisión adicional. {describirCotejo(pendiente)}</AlertDescription>
                </Alert>
                <div className="space-y-1">
                  <Label htmlFor={motivoId}>Motivo de la revisión</Label>
                  <Input id={motivoId} aria-label="Motivo de la revisión" value={motivo} maxLength={300}
                    onChange={(e) => { justificar(e.target.value); aceptar(false); }} />
                </div>
                <p className="text-label text-muted-foreground">Describe qué verificaste y en qué página, de 8 a 300 caracteres. Evita datos personales o números de cuenta.</p>
                <div className="flex items-start gap-2">
                  <Checkbox id={aceptoId} disabled={!motivoValido(motivo) || bloqueado} checked={acepto}
                    onCheckedChange={(v) => aceptar(v === true)} />
                  <Label htmlFor={aceptoId} className="font-normal leading-snug">
                    Autorizo esta excepción con el motivo indicado. La decisión quedará registrada con mi usuario.
                  </Label>
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" loading={ocupado} disabled={!confirmado || bloqueado || requiereAutorizacion(pendiente, acepto, motivo)}
              onClick={() => void comprobar()}>{pendiente ? "Confirmar con excepción" : "Comprobar cifras"}</Button>
            {estado.status !== "verified" && (
              <Button type="button" variant="outline" disabled={!permiteBorrador || obsoleto}
                onClick={() => guardar({ ...datos, status: "review" })}>Guardar borrador</Button>
            )}
            <Button type="button" variant="ghost" onClick={() => (hayCambios ? setConfirmCerrar(true) : cerrar())}>Cerrar sin guardar</Button>
          </div>
        </fieldset>
      </CardContent>
      <ConfirmActionDialog
        open={confirmCerrar} onOpenChange={setConfirmCerrar} variant="destructive"
        title="¿Descartar los cambios sin guardar?"
        description="Se perderán las correcciones realizadas en la revisión del PDF."
        confirmLabel="Descartar cambios" cancelLabel="Seguir editando"
        onConfirm={() => { setConfirmCerrar(false); cerrar(); }}
      />
    </Card>
  );
}
