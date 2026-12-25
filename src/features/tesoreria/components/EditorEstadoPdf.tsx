import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import {
  lecturaPdf, lecturaVacia, MAX_PAGINAS_PDF, revisarLecturaPdf, totalesPdf,
  type LecturaPdf, type CuentaPdf,
} from "../domain/estadoPdf";
import type { EstadoPdf } from "../services/estadoPdf";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { MovimientosEstadoPdf } from "./MovimientosEstadoPdf";
import { CotejoTextoPdf } from "./CotejoTextoPdf";
import { useCotejoTextoPdf } from "../hooks/useCotejoTextoPdf";
import { describirCotejo, filasIguales, motivoValido, type DecisionPdf, type EvaluacionPdf } from "../domain/revisionPdf";

const campos = [
  ["opening", "Saldo inicial"], ["closing", "Saldo final"],
  ["credits", "Total de abonos"], ["debits", "Total de cargos"],
  ["creditCount", "Número de abonos"], ["debitCount", "Número de cargos"],
] as const;

type Cambiar = (cambios: Partial<LecturaPdf>) => void;
function paginasEsperadas(paginas: number | null) {
  return paginas && Number.isInteger(paginas) && paginas > 0 && paginas <= MAX_PAGINAS_PDF
    ? Array.from({ length: paginas }, (_, i) => i + 1) : [];
}

function Resumen({ datos, cambiar, paginasFijas }: { datos: LecturaPdf; cambiar: Cambiar; paginasFijas: boolean }) {
  const fromId = useId();
  const toId = useId();
  const faltantes = paginasEsperadas(datos.pages);
  const revisadas = new Set(datos.readPages);
  const pendientes = faltantes.filter((n) => !revisadas.has(n));
  return (
    <>
      <p>Compara el resumen con el detalle de todas las páginas. Si el banco omite los conteos, cuenta los movimientos del PDF por separado. Si no hay movimientos, registra ceros en los totales y conteos.</p>
      {datos.bank === "BBVA" && (
        <p>
          La portada puede venir sin texto. Revisa también los movimientos en la página del resumen y sus
          referencias en la siguiente. Usa la columna de cargos o abonos para el signo, incluso si el texto dice «Pago».
        </p>
      )}
      {datos.bank === "BASE" && (
        <p>En Banco BASE suma depósitos e intereses pagados como abonos. Verifica que la comisión cobrada menos el descuento sea igual a la comisión efectiva. Suma retiros, comisión efectiva e IVA como cargos. Omite el desglose repetido y registra solo los movimientos impresos.</p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <label>Banco
          <select className="block h-10 w-full rounded-md border bg-background" value={datos.bank ?? ""}
            onChange={(e) => cambiar({ bank: e.target.value === "BASE" ? "BASE" : e.target.value === "BBVA" ? "BBVA" : null })}>
            <option value="">Selecciona</option>
            <option value="BBVA">BBVA</option>
            <option value="BASE">Banco BASE</option>
          </select>
        </label>
        <label>Últimos 4 dígitos
          <Input aria-label="Últimos 4 dígitos" type="text" inputMode="numeric" maxLength={4} value={datos.accountLast4 ?? ""}
            onChange={(e) => cambiar({ accountLast4: e.target.value || null })} />
        </label>
        <label>Moneda
          <select className="block h-10 w-full rounded-md border bg-background" value={datos.currency ?? ""}
            onChange={(e) => cambiar({ currency: e.target.value === "MXN" ? "MXN" : e.target.value === "USD" ? "USD" : null })}>
            <option value="">Selecciona</option>
            <option>MXN</option>
            <option>USD</option>
          </select>
        </label>
        <div className="space-y-1">
          <label htmlFor={fromId} className="block">Inicio del estado</label>
          <DatePickerMx
            id={fromId}
            aria-label="Inicio del estado"
            value={datos.from ?? ""}
            onChange={(v) => cambiar({ from: v || null })}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={toId} className="block">Fin del estado</label>
          <DatePickerMx
            id={toId}
            aria-label="Fin del estado"
            value={datos.to ?? ""}
            onChange={(v) => cambiar({ to: v || null })}
          />
        </div>
        <label>Páginas del PDF
          <Input aria-label="Páginas del PDF" type="number" min={1} max={MAX_PAGINAS_PDF} value={datos.pages ?? ""} readOnly={paginasFijas}
            onChange={(e) => cambiar({ pages: e.target.valueAsNumber || null, readPages: [] })} />
        </label>
        {campos.map(([campo, nombre]) => (
          <label key={campo}>{nombre}
            <Input aria-label={nombre} type="number" step={campo.endsWith("Count") ? 1 : "0.01"} value={datos[campo] ?? ""}
              onChange={(e) => cambiar({ [campo]: e.target.value === "" ? null : e.target.valueAsNumber })} />
          </label>
        ))}
      </div>
      <p>Páginas revisadas · {revisadas.size} de {datos.pages ?? "?"}</p>
      {!!faltantes.length && (pendientes.length > 0 || datos.readPages.length !== faltantes.length) && (
        <div className="space-y-1">
          {!!pendientes.length && <p>Páginas por revisar · {pendientes.slice(0, 20).join(", ")}{pendientes.length > 20 && "…"}</p>}
          <Button type="button" variant="outline" size="sm" onClick={() => cambiar({ readPages: faltantes })}>
            Ya cotejé todas las páginas con el PDF
          </Button>
        </div>
      )}
    </>
  );
}

function requiereAutorizacion(pendiente: EvaluacionPdf | undefined, acepto: boolean, motivo: string) {
  return !!pendiente && (!acepto || !motivoValido(motivo));
}

function paginasOriginal(estado: EstadoPdf) {
  // Un borrador manual puede contener un error de captura. La detección física del PDF sí es fija.
  return estado.pagesDetected === undefined ? estado.lectura?.pages : estado.pagesDetected;
}

export function EditorEstadoPdf({ cuenta, estado, ocupado, obsoleto, guardar, cerrar }: {
  cuenta: CuentaPdf;
  estado: EstadoPdf;
  ocupado: boolean;
  obsoleto: boolean;
  guardar: (lectura: LecturaPdf, decision?: DecisionPdf, diferenciaLocal?: boolean) => void | Promise<EvaluacionPdf | void>;
  cerrar: () => void;
}) {
  const paginasDetectadas = paginasOriginal(estado);
  const [datos, actualizar] = useState(() => {
    const inicial = estado.lectura ?? lecturaVacia();
    return paginasDetectadas && inicial.pages !== paginasDetectadas
      ? { ...inicial, pages: paginasDetectadas, readPages: [] } : inicial;
  });
  const [confirmado, confirmar] = useState(false);
  const [pendiente, solicitar] = useState<EvaluacionPdf>();
  const [motivo, justificar] = useState("");
  const [acepto, aceptar] = useState(false);
  const reiniciar = () => { confirmar(false); solicitar(undefined); justificar(""); aceptar(false); };
  const cambiar: Cambiar = (campos) => {
    actualizar((anterior) => ({ ...anterior, ...campos, status: "review" }));
    reiniciar();
  };
  const errores = revisarLecturaPdf(datos, cuenta, estado);
  const cotejo = useCotejoTextoPdf(cuenta.id, estado, datos);
  const bloqueado = !!errores.length || obsoleto || cotejo.bloqueado;
  const totales = totalesPdf(datos);
  const mostrar = (n: number) => formatoImporteRevision(n / 100, cuenta.moneda);
  const repetidas = filasIguales(datos);
  const permiteBorrador = estado.status !== "verified" && lecturaPdf.safeParse(datos).success;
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
    <fieldset disabled={ocupado} className="min-w-0 space-y-3 rounded-lg border p-3">
      <legend className="font-medium">Revisión del PDF · versión {estado.version}</legend>
      {estado.status === "verified" && (
        <p>
          Corrige cada fila en su lugar. Si ya la vinculaste, justifica primero la reversión. Las demás filas
          conservan sus vínculos. Los renglones con historial se conservan y las versiones anteriores quedan registradas.
        </p>
      )}
      <p>Compara la apertura con el cierre anterior, también en meses sin movimientos.</p>
      <Resumen datos={datos} cambiar={cambiar} paginasFijas={!!paginasDetectadas} />
      <MovimientosEstadoPdf lineas={datos.lines} cambiar={(lines) => cambiar({ lines })} />
      <div className="space-y-2 rounded-md bg-muted p-3">
        <p>Detalle calculado · {totales.creditCount} abonos por {mostrar(totales.credits)} y {totales.debitCount} cargos por {mostrar(totales.debits)}.</p>
        {errores.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 pl-4">
            {errores.map((aviso) => <li key={aviso}>{aviso}</li>)}
          </ul>
        )}
        {repetidas && <p role="alert">Hay movimientos idénticos. Comprueba cada repetición en el original.</p>}
        <CotejoTextoPdf resultado={cotejo} alCambiar={reiniciar} />
        {obsoleto && <p role="alert">La versión cambió. Conserva tus correcciones y vuelve a abrir la lectura actual.</p>}
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={confirmado} disabled={bloqueado}
            onChange={(e) => e.target.checked ? confirmar(true) : reiniciar()} />
          Cotejé los saldos y todos los movimientos con el PDF, incluidas las posibles repeticiones.
        </label>
        {pendiente && <div className="space-y-2 rounded-md border p-3">
          <p role="alert">El servidor requiere una revisión adicional. {describirCotejo(pendiente)}</p>
          <label>Motivo de la revisión
            <Input aria-label="Motivo de la revisión" value={motivo} maxLength={300}
              onChange={(e) => { justificar(e.target.value); aceptar(false); }} />
          </label>
          <p>Describe qué verificaste y en qué página, de 8 a 300 caracteres. Evita datos personales o números de cuenta.</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" disabled={!motivoValido(motivo) || bloqueado} checked={acepto}
              onChange={(e) => aceptar(e.target.checked)} />
            Autorizo esta excepción con el motivo indicado. La decisión quedará registrada con mi usuario.
          </label>
        </div>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!confirmado || bloqueado || requiereAutorizacion(pendiente, acepto, motivo)}
          onClick={() => void comprobar()}>{pendiente ? "Confirmar con excepción" : "Comprobar cifras"}</Button>
        {estado.status !== "verified" && (
          <Button type="button" variant="outline" disabled={!permiteBorrador || obsoleto}
            onClick={() => guardar({ ...datos, status: "review" })}>Guardar borrador</Button>
        )}
        <Button type="button" variant="ghost" onClick={cerrar}>Cerrar sin guardar</Button>
      </div>
    </fieldset>
  );
}
