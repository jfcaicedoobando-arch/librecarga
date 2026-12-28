import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { conciliacion2027 } from "@/lib/conciliacion2027";
import { useState, type ChangeEvent, type RefObject } from "react";
import { Upload, Sparkles, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { toleranciaMonto, TOLERANCIA_DIAS } from "@/lib/domain/tolerancia";
import { etiquetasFiltroAuxiliar, type EstadoFiltroAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

interface CuentaOpcion {
  id: string;
  banco: string;
  alias: string;
  moneda: string;
}

interface FiltroAuxiliar {
  estado: EstadoFiltroAuxiliar;
  onEstadoChange: (estado: EstadoFiltroAuxiliar) => void;
  enAuxiliar?: boolean;
}

interface Props {
  cuentas: CuentaOpcion[];
  cuentaId: string;
  cuentasLoading?: boolean;
  cuentasError?: boolean;
  reintentandoCuentas?: boolean;
  onRetryCuentas?: () => void;
  onCuentaChange: (id: string) => void;
  filtro: FiltroAuxiliar;
  pendientesCount: number;
  pendientesCuenta?: number;
  isAutoConciliando: boolean;
  onConciliarExactos: () => void;
  onAbrirManual: () => void;
  fileRef: RefObject<HTMLInputElement | null>;
  onFile: (e: ChangeEvent<HTMLInputElement>) => void;
  importando: boolean;
  /** Espejo UI de la política RLS de `bbva_movimientos` (tesorero + admins). */
  permisos: { capturar: boolean; revisar: boolean; piloto?: boolean | null; onRetryPiloto?: () => void };
}

const botonManual = (cuentaId: string, onAbrirManual: () => void) => (
  <Hint label={!cuentaId ? "Selecciona una cuenta bancaria para capturar movimientos." : undefined}>
    <span className="inline-flex" tabIndex={!cuentaId ? 0 : undefined}>
      <Button variant="outline" onClick={onAbrirManual} disabled={!cuentaId}><Plus className="h-4 w-4 mr-2" /> Movimiento manual</Button>
    </span>
  </Hint>
);
const botonImportar = (cuentaId: string, importando: boolean, fileRef: RefObject<HTMLInputElement | null>, secundaria = false) => (
  <Hint label={!cuentaId ? "Selecciona una cuenta bancaria para importar movimientos." : undefined}>
    <span className="inline-flex" tabIndex={!cuentaId || importando ? 0 : undefined}>
      <Button variant={secundaria || !cuentaId || importando ? "outline" : "default"} onClick={() => fileRef.current?.click()} disabled={!cuentaId || importando} loading={importando}>
        <Upload className="size-4 mr-2" />{importando ? "Importando…" : "Importar XLSX/CSV"}
      </Button>
    </span>
  </Hint>
);
const permiteImportar = (piloto: boolean | null, revisar: boolean) =>
  piloto === false || (piloto === true && revisar);
const sinVacio = (id: string) => id || undefined;

export function ConciliacionToolbar({
  cuentas, cuentaId, cuentasLoading, cuentasError, reintentandoCuentas, onRetryCuentas,
  onCuentaChange, filtro: { estado, onEstadoChange, enAuxiliar },
  pendientesCount, pendientesCuenta, isAutoConciliando, onConciliarExactos, onAbrirManual,
  fileRef, onFile, importando, permisos: { capturar: puedeCapturar, revisar: puedeRevisar, piloto = conciliacion2027, onRetryPiloto },
}: Props) {
  return (
    <Card>
      <CardContent density="compact" className="flex flex-wrap gap-3 items-center">
        <Select value={sinVacio(cuentaId)} onValueChange={onCuentaChange} disabled={cuentasLoading || cuentasError || cuentas.length === 0}>
          <SelectTrigger aria-label="Cuenta bancaria" className="w-full sm:w-[260px]">
            <SelectValue placeholder={textoSelectorCuenta(cuentasLoading, cuentasError, cuentas.length)} />
          </SelectTrigger>
          <SelectContent>
            {cuentas.map((c) => <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>)}
          </SelectContent>
        </Select>
        {cuentasError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-body-sm text-destructive">No se pudieron consultar las cuentas bancarias.</p>
            <Button size="sm" variant="outline" onClick={onRetryCuentas} loading={reintentandoCuentas}>Reintentar</Button>
          </div>
        )}

        <FiltroEstadoAuxiliar estado={estado} onEstadoChange={onEstadoChange} disabled={!cuentaId} visible={!enAuxiliar} />

        <div className="flex-1" />

        {piloto === null && <div className="flex flex-wrap items-center gap-2">
          <p role="status">Importación y conciliación en espera de verificar la empresa.</p>
          {onRetryPiloto && <Button size="sm" variant="outline" onClick={onRetryPiloto}>Volver a verificar empresa</Button>}
        </div>}
        {piloto === false && <ConciliarCoincidencias
          moneda={cuentas.find((c) => c.id === cuentaId)?.moneda}
          cuentaId={cuentaId} estado={estado} pendientesCount={pendientesCount}
          pendientesCuenta={pendientesCuenta} isAutoConciliando={isAutoConciliando}
          onConciliarExactos={onConciliarExactos}
        />}

        {puedeCapturar ? (
          <>
            {botonManual(cuentaId, onAbrirManual)}
            {permiteImportar(piloto, puedeRevisar) && (
              <><input ref={fileRef} type="file" accept=".xlsx,.csv" onChange={onFile} className="hidden" />{botonImportar(cuentaId, importando, fileRef, enAuxiliar)}</>
            )}
          </>
        ) : (
          <span className="text-body-sm text-muted-foreground">
            Sólo tesorería puede capturar o importar movimientos bancarios.
          </span>
        )}
      </CardContent>
    </Card>
  );
}

export function FiltroEstadoAuxiliar({ estado, onEstadoChange, disabled, visible = true }: Pick<FiltroAuxiliar, "estado" | "onEstadoChange">
  & { disabled?: boolean; visible?: boolean }) {
  if (!visible) return null;
  return (
    <Select value={estado} onValueChange={(v) => onEstadoChange(v as EstadoFiltroAuxiliar)} disabled={disabled}>
      <SelectTrigger aria-label="Estado de conciliación" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
      <SelectContent>
        {Object.entries(etiquetasFiltroAuxiliar).map(([valor, etiqueta]) =>
          <SelectItem key={valor} value={valor}>{etiqueta}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

type ConciliarProps = Pick<Props, "cuentaId" | "pendientesCount" | "pendientesCuenta"
  | "isAutoConciliando" | "onConciliarExactos"> & { estado: EstadoFiltroAuxiliar; moneda?: string };

function ConciliarCoincidencias({
  moneda, cuentaId, estado, pendientesCount, pendientesCuenta, isAutoConciliando, onConciliarExactos,
}: ConciliarProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const filtroOcultaPendientes = (estado === "Conciliado" || estado === "Ignorado")
    && pendientesCount === 0 && (pendientesCuenta ?? 0) > 0;
  const ayudaAuto = moneda
    ? `Aplica la conciliación automáticamente sólo si existe una coincidencia única: misma moneda y dirección, diferencia de monto de hasta ${toleranciaMonto(moneda)} ${moneda} y de fecha de hasta ${TOLERANCIA_DIAS} días. Las coincidencias ambiguas requieren revisión manual.`
    : "Selecciona una cuenta para revisar la tolerancia de conciliación automática.";

  const autoDisabled = !cuentaId || isAutoConciliando || pendientesCount === 0;
  return (
    <>
      <Hint label={ayudaAuto}>
        <span className="inline-flex" tabIndex={autoDisabled ? 0 : undefined}>
          <Button
            variant="outline"
            onClick={() => { if (!isAutoConciliando) setConfirmOpen(true); }}
            aria-describedby={filtroOcultaPendientes ? "conciliacion-filtro-pendientes" : undefined}
            disabled={autoDisabled}
            loading={isAutoConciliando}
          >
            <Sparkles className="size-4 mr-2 text-primary" />
            {isAutoConciliando ? "Conciliando…" : "Conciliar coincidencias únicas"}
          </Button>
        </span>
      </Hint>
      {filtroOcultaPendientes && (
        <p id="conciliacion-filtro-pendientes" className="text-body-sm text-muted-foreground">
          Cambia el filtro a Sin pago asociado para revisar coincidencias.
        </p>
      )}
      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={(o) => { if (o || !isAutoConciliando) setConfirmOpen(o); }}
        title="Conciliar coincidencias únicas"
        description={`Se conciliarán automáticamente los movimientos pendientes (${pendientesCount}) que tengan una coincidencia única dentro de la tolerancia configurada.`}
        confirmLabel="Conciliar"
        isPending={isAutoConciliando}
        onConfirm={() => {
          if (isAutoConciliando) return;
          onConciliarExactos();
          setConfirmOpen(false);
        }}
      />
    </>
  );
}

function textoSelectorCuenta(cargando: boolean | undefined, error: boolean | undefined, cantidad: number) {
  if (cargando) return "Cargando cuentas…";
  if (error) return "Cuentas no disponibles";
  return cantidad === 0 ? "No hay cuentas activas" : "Selecciona cuenta…";
}
