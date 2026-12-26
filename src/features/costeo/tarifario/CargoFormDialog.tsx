/** Alta/edición de un cargo FOB de agente o cargo local de naviera. */
import { useRef, useState } from "react";
import { Receipt } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { costeo } from "../queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { listarEntidadesCargo, guardarCargo, type CargoTarifario, type TipoCargo } from "./cargosService";
import { ConceptoNavieraSelect } from "./ConceptoNavieraSelect";

interface Props {
  tipo: TipoCargo;
  orgId: string;
  cargo: CargoTarifario | null;
  onClose: () => void;
  onSaved: () => void;
}

function valoresIniciales(tipo: TipoCargo, cargo: CargoTarifario | null) {
  const fob = tipo === "fob";
  return {
    entidad: cargo?.entidad_id ?? "",
    concepto: cargo?.concepto ?? (fob ? "Cargos FOB" : "Revalidación"),
    monto: cargo ? String(cargo.monto) : "",
    moneda: cargo?.moneda ?? (fob ? "USD" : "MXN"),
    unidad: cargo?.unidad ?? "",
    aplicaIva: cargo?.aplica_iva ?? false,
  };
}

function esMontoValido(raw: string): boolean {
  const n = Number(raw);
  return raw.trim().length > 0 && Number.isFinite(n) && n >= 0;
}

function CargoConceptoField({ tipo, concepto, setConcepto, invalido }: {
  tipo: TipoCargo; concepto: string; setConcepto: (v: string) => void; invalido: boolean;
}) {
  if (tipo === "fob") {
    return (
      <div className="space-y-1 md:col-span-2">
        <Label htmlFor="cargo-concepto">Concepto</Label>
        <Input id="cargo-concepto" value={concepto} aria-invalid={invalido || undefined} onChange={(e) => setConcepto(e.target.value)} />
        {invalido && <p role="alert" className="text-body-sm text-destructive">Captura el concepto del cargo.</p>}
      </div>
    );
  }
  return (
    <div className="md:col-span-2">
      <ConceptoNavieraSelect value={concepto} onChange={setConcepto} />
      {invalido && <p role="alert" className="mt-1 text-body-sm text-destructive">Selecciona un concepto.</p>}
    </div>
  );
}

function CargoEntidadField({
  tipo, entidad, setEntidad, entidades, disabled, invalida, cargando, error, reintentando, onRetry,
}: {
  tipo: TipoCargo; entidad: string; setEntidad: (v: string) => void;
  entidades: { id: string; nombre: string }[]; disabled: boolean; invalida: boolean;
  cargando: boolean; error: boolean; reintentando: boolean; onRetry: () => void;
}) {
  return (
    <div className="space-y-1 md:col-span-2">
      <Label htmlFor="cargo-entidad">{tipo === "fob" ? "Agente" : "Naviera"}</Label>
      <Select value={entidad || undefined} onValueChange={setEntidad} disabled={disabled}>
        <SelectTrigger id="cargo-entidad" aria-invalid={invalida || undefined} aria-describedby={invalida ? "cargo-entidad-error" : undefined}>
          <SelectValue placeholder="Selecciona" />
        </SelectTrigger>
        <SelectContent>{entidades.map((e) => <SelectItem key={e.id} value={e.id}>{e.nombre}</SelectItem>)}</SelectContent>
      </Select>
      {invalida && <p id="cargo-entidad-error" role="alert" className="text-body-sm text-destructive">Selecciona {tipo === "fob" ? "un agente" : "una naviera"}.</p>}
      <EstadoCatalogoCargo tipo={tipo} cargando={cargando} sinOpciones={entidades.length === 0}
        error={error} reintentando={reintentando} onRetry={onRetry} />
    </div>
  );
}

export function CargoFormDialog({ tipo, orgId, cargo, onClose, onSaved }: Props) {
  const catalogo = useQuery({ queryKey: costeo.tarifario.entidades(tipo), queryFn: () => listarEntidadesCargo(tipo) });
  const entidades = catalogo.data ?? [];
  const sinOpciones = entidades.length === 0;
  const ini = valoresIniciales(tipo, cargo);
  const [entidad, setEntidad] = useState(ini.entidad);
  const [concepto, setConcepto] = useState(ini.concepto);
  const [monto, setMonto] = useState(ini.monto);
  const [intentoGuardar, setIntentoGuardar] = useState(false);
  const montoRef = useRef<HTMLInputElement>(null);
  const [moneda, setMoneda] = useState(ini.moneda);
  const [unidad, setUnidad] = useState(ini.unidad);
  const [aplicaIva, setAplicaIva] = useState(ini.aplicaIva);
  const [busy, setBusy] = useState(false);

  const montoValido = esMontoValido(monto);
  const entidadInvalida = intentoGuardar && !entidad;
  const conceptoInvalido = intentoGuardar && !concepto.trim();
  const montoInvalido = intentoGuardar && !montoValido;
  const isDirty = JSON.stringify({ entidad, concepto, monto, moneda, unidad, aplicaIva }) !== JSON.stringify(ini);

  const guardar = async () => {
    if (busy) return;
    setIntentoGuardar(true);
    if (!montoValido) { montoRef.current?.focus(); return; }
    if (!entidad || !concepto.trim()) return;
    setBusy(true);
    try {
      await guardarCargo(tipo, orgId, { entidad_id: entidad, concepto: concepto.trim(), monto: Number(monto), moneda, unidad: unidad.trim() || null, aplica_iva: aplicaIva }, cargo?.id);
      notifySuccess(undefined, { title: "Cargo guardado" });
      onSaved();
      onClose();
    } catch (error) {
      notifyError(undefined, { title: "No se pudo guardar el cargo. Revisa que tengas permiso de Pricing.", error, method: "guardarCargo" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialogShell open onOpenChange={(o) => { if (!o && !busy) onClose(); }} icon={Receipt} busy={busy} isDirty={isDirty}
      title={cargo ? "Editar cargo" : "Nuevo cargo"}
      footer={<>
        <FormDialogCancelarBoton onCancelar={onClose} disabled={busy} />
        <Button onClick={() => void guardar()} disabled={busy || (sinOpciones && !entidad)} loading={busy}>
          {busy ? "Guardando cargo…" : "Guardar"}
        </Button>
      </>}>
      <div className="grid gap-3 md:grid-cols-2">
        <CargoEntidadField
          tipo={tipo} entidad={entidad} setEntidad={setEntidad} entidades={entidades}
          disabled={sinOpciones || busy} invalida={entidadInvalida} cargando={catalogo.isLoading}
          error={catalogo.isError} reintentando={catalogo.isFetching} onRetry={() => void catalogo.refetch()}
        />
        <CargoConceptoField tipo={tipo} concepto={concepto} setConcepto={setConcepto} invalido={conceptoInvalido} />
        <div className="space-y-1">
          <Label htmlFor="cargo-monto">Monto</Label>
          <Input
            id="cargo-monto"
            ref={montoRef}
            inputMode="decimal"
            value={monto}
            required
            aria-invalid={montoInvalido || undefined}
            aria-describedby={montoInvalido ? "cargo-monto-error" : undefined}
            onChange={(e) => setMonto(e.target.value)}
          />
          {montoInvalido && <p id="cargo-monto-error" role="alert" className="text-body-sm text-destructive">
            Captura el monto. Escribe 0 si el cargo no tiene costo.
          </p>}
        </div>
        <div className="space-y-1">
          <Label htmlFor="cargo-moneda">Moneda</Label>
          <Select value={moneda} onValueChange={setMoneda}>
            <SelectTrigger id="cargo-moneda"><SelectValue /></SelectTrigger>
            <SelectContent>{["USD", "MXN", "EUR"].map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1 md:col-span-2"><Label htmlFor="cargo-unidad">Unidad</Label><Input id="cargo-unidad" placeholder="Por contenedor, por BL…" value={unidad} onChange={(e) => setUnidad(e.target.value)} /></div>
        <div className="flex items-center gap-2 md:col-span-2">
          <Checkbox id="cargo-iva" checked={aplicaIva} onCheckedChange={(v) => setAplicaIva(v === true)} />
          <Label htmlFor="cargo-iva">Aplica IVA (se suma al monto en la lista)</Label>
        </div>
      </div>
    </FormDialogShell>
  );
}

function EstadoCatalogoCargo({ tipo, cargando, error, sinOpciones, reintentando, onRetry }: {
  tipo: TipoCargo;
  cargando: boolean;
  error: boolean;
  sinOpciones: boolean;
  reintentando: boolean;
  onRetry: () => void;
}) {
  if (cargando) {
    return <div role="status"><EmptyStateInline loading density="compact" message="Cargando opciones del catálogo…" /></div>;
  }
  if (error) {
    return <ErrorStateInline message="No se pudo consultar el catálogo del cargo." onRetry={onRetry} retrying={reintentando} />;
  }
  if (!sinOpciones) return null;

  const esFob = tipo === "fob";
  return <EmptyStateInline density="compact"
    message={esFob ? "No hay agentes activos." : "No hay navieras activas."}
    hint={esFob ? "Da de alta un agente en Costeo › Agentes." : "Da de alta una naviera en Costeo › Condiciones por naviera."}
  />;
}
